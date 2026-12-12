"""Exercise the sync API with throwaway credentials and temporary SQLite databases."""

import base64
import os
import secrets
import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, closing
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from sync_server import MAX_PAYLOAD, create_app


def random64(size):
    return base64.b64encode(secrets.token_bytes(size)).decode()


def envelope():
    return "EQ1." + random64(12) + "." + random64(40)


def auth(session):
    return {"Authorization": "Bearer " + session["token"]}


class SyncServiceTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = Path(tmp.name, "db", "sync.sqlite3")
        self.invite = "邀请码-" + secrets.token_hex(8)
        self.login = {"username": "Player_01", "password": random64(32)}
        env = patch.dict(os.environ, EQ_SYNC_DB=str(self.db), EQ_SYNC_INVITE=self.invite,
                         EQ_SYNC_ALLOWED_ORIGINS="")
        env.start()
        self.addCleanup(env.stop)
        self.clients = ExitStack()
        self.addCleanup(self.clients.close)
        self.client = self.clients.enter_context(TestClient(create_app()))

    def register(self, **options):
        body = {**self.login, "invite": self.invite, **options}
        response = self.client.post("/sync/register", json=body)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "no-store")
        return response.json()

    def test_registration_gate_normalization_and_credentials(self):
        self.assertEqual(self.client.get("/sync/health").json(),
                         {"ok": True, "app": "eq-coach", "registration_open": True})
        response = self.client.post("/sync/register", json={**self.login, "invite": "wrong"})
        self.assertEqual(response.status_code, 403)
        user = self.register()
        self.assertEqual(user["username"], "player_01")
        self.assertEqual(len(base64.b64decode(user["salt"], validate=True)), 16)
        duplicate = self.client.post("/sync/register", json={**self.login, "invite": self.invite,
                                                              "username": "player_01"})
        self.assertEqual(duplicate.status_code, 409)
        for username in ["player_01", "not-found"]:
            response = self.client.post("/sync/login", json={"username": username, "password": random64(32)})
            self.assertEqual(response.status_code, 401)
        with closing(sqlite3.connect(self.db)) as db:
            stored = "\n".join(db.iterdump())
            for secret in [self.invite, self.login["password"], user["token"]]:
                self.assertNotIn(secret, stored)

    def test_restart_disabled_registration_and_persistence(self):
        user = self.register()
        payload = envelope()
        write = self.client.put("/sync/snapshot", headers=auth(user), json={"revision": 0, "payload": payload})
        self.assertEqual(datetime.fromisoformat(write.json()["updated_at"]).utcoffset(), timedelta(0))
        os.environ["EQ_SYNC_INVITE"] = ""
        with TestClient(create_app()) as restarted:
            self.assertFalse(restarted.get("/sync/health").json()["registration_open"])
            body = {**self.login, "invite": ""}
            self.assertEqual(restarted.post("/sync/register", json=body).status_code, 403)
            session = restarted.post("/sync/login", json=self.login).json()
            self.assertEqual(session["salt"], user["salt"])
            self.assertNotEqual(session["token"], user["token"])
            for item in [user, session]:
                read = restarted.get("/sync/snapshot", headers=auth(item))
                self.assertEqual(read.json(), {**write.json(), "payload": payload, "revision": 1})

    def test_concurrent_updates_and_stale_clears(self):
        headers = auth(self.register())
        other = auth(self.client.post("/sync/login", json=self.login).json())
        path = "/sync/snapshot"
        self.assertEqual(self.client.get(path, headers=headers).json(),
                         {"revision": 0, "payload": None, "updated_at": None})
        payloads = [envelope(), envelope()]

        def upload(i):
            return self.client.put(path, headers=[headers, other][i],
                                   json={"revision": 0, "payload": payloads[i]}).status_code

        with ThreadPoolExecutor(2) as pool:
            statuses = list(pool.map(upload, range(2)))
        self.assertCountEqual(statuses, [200, 409])
        stale = self.client.request("DELETE", path, headers=other, json={"revision": 0})
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(self.client.get(path, headers=headers).json()["payload"], payloads[statuses.index(200)])
        clear = self.client.request("DELETE", path, headers=other, json={"revision": 1})
        self.assertEqual(clear.json()["revision"], 2)
        self.assertEqual(self.client.get(path, headers=headers).json(), {**clear.json(), "payload": None})
        self.assertEqual(upload(0), 409)

    def test_isolation_logout_expiry_and_account_deletion(self):
        user = self.register()
        personal = auth(user)
        another = auth(self.register(username="separate"))
        path = "/sync/snapshot"
        self.assertEqual(self.client.put(path, headers=another, json={"revision": 0, "payload": envelope()}).status_code, 200)
        self.assertEqual(self.client.get(path, headers=personal).json()["revision"], 0)
        self.assertEqual(self.client.get(path).status_code, 401)
        self.assertEqual(self.client.post("/sync/logout", headers=personal).status_code, 200)
        self.assertEqual(self.client.get(path, headers=personal).status_code, 401)
        current, second = [auth(self.client.post("/sync/login", json=self.login).json()) for _ in range(2)]
        invalid = self.client.request("DELETE", "/sync/account", headers=current, json={"password": random64(32)})
        self.assertEqual(invalid.status_code, 401)
        valid = self.client.request("DELETE", "/sync/account", headers=current, json={"password": self.login["password"]})
        self.assertEqual(valid.status_code, 200)
        self.assertEqual(self.client.post("/sync/login", json=self.login).status_code, 401)
        self.assertNotEqual(self.register()["salt"], user["salt"])
        for headers in [current, second]:
            self.assertEqual(self.client.get(path, headers=headers).status_code, 401)
        self.assertEqual(self.client.get(path, headers=another).json()["revision"], 1)
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("UPDATE eq_sessions SET expires_at=0")
            db.commit()
        self.assertEqual(self.client.get(path, headers=another).status_code, 401)

    def test_invalid_input_no_echo_and_request_limits(self):
        headers = auth(self.register())
        malformed = self.client.post("/sync/login", json={**self.login, "extra": self.invite})
        self.assertEqual(malformed.status_code, 422)
        self.assertNotIn(self.invite, malformed.text)
        self.assertNotIn(self.login["password"], malformed.text)
        for payload in ["unencrypted", "EQ1.!!!.!!!", "EQ1." + random64(12) + "." + random64(8),
                        "LF1." + random64(12) + "." + random64(24)]:
            result = self.client.put("/sync/snapshot", headers=headers, json={"revision": 0, "payload": payload})
            self.assertEqual(result.status_code, 422)
            self.assertNotIn(payload, result.text)
        for rev in [None, -1, False, "0", 2**63]:
            result = self.client.request("DELETE", "/sync/snapshot", headers=headers, json={"revision": rev})
            self.assertEqual(result.status_code, 422)
        huge = self.client.put("/sync/snapshot", headers=headers, json={"revision": 0, "payload": "A" * (MAX_PAYLOAD + 1)})
        self.assertEqual(huge.status_code, 413)
        self.assertEqual(self.client.post("/sync/login", content=b" " * 8193).status_code, 413)
        chunks = iter([b" " * 5000, b" " * 5000])
        self.assertEqual(self.client.post("/sync/login", content=chunks).status_code, 413)
        self.assertEqual(self.client.get("/sync/snapshot", headers=headers).json()["revision"], 0)

    def test_cors_preflight_and_disallowed_writes(self):
        session = auth(self.register())
        for origin in ["https://airzhixian-cloud.github.io", "http://127.0.0.1:3000", "http://[::1]:8300"]:
            headers = {"Origin": origin, "Access-Control-Request-Method": "PUT",
                       "Access-Control-Request-Headers": "Authorization,Content-Type"}
            response = self.client.options("/sync/snapshot", headers=headers)
            self.assertEqual(response.headers["access-control-allow-origin"], origin)
        for origin in ["null", "https://airzhixian-cloud.github.io.example.org", "http://localhost.invalid"]:
            response = self.client.post("/sync/logout", headers={**session, "Origin": origin})
            self.assertEqual(response.status_code, 403)
            self.assertNotIn("access-control-allow-origin", response.headers)
        os.environ["EQ_SYNC_ALLOWED_ORIGINS"] = "https://app.example.org, https://example.org"
        custom = self.clients.enter_context(TestClient(create_app()))
        for origin, expected in [("https://example.org", 200), ("http://localhost", 403)]:
            response = custom.get("/sync/snapshot", headers={**session, "Origin": origin})
            self.assertEqual(response.status_code, expected)

    def test_registration_rate_limit(self):
        body = {**self.login, "invite": "invalid"}
        statuses = [self.client.post("/sync/register", json=body).status_code for _ in range(6)]
        self.assertEqual(statuses, [403] * 5 + [429])

    def test_login_rate_limits_and_window_reset(self):
        def failed_login(username):
            body = {**self.login, "username": username}
            return self.client.post("/sync/login", json=body).status_code

        with patch("sync_server.verifier"), patch("sync_server.monotonic", return_value=0) as now:
            for _ in range(10):
                self.assertEqual(failed_login("alice"), 401)
            self.assertEqual(failed_login("Alice"), 429)
            for i in range(20):
                self.assertEqual(failed_login(f"user{i}"), 401)
            self.assertEqual(failed_login("bob"), 429)
            now.return_value = 301
            self.assertEqual(failed_login("Alice"), 401)


if __name__ == "__main__":
    unittest.main()
