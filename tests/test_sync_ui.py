"""Browser-to-server sync and portable backup tests. All services run on loopback."""

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import uuid
from contextlib import ExitStack
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
INVITE = "sync-ui-test-invitation"
PASSWORD = "correct sample passphrase for this test"
MODEL_KEY = "example-private-model-key"
BACKUP_PASSWORD = "a different local backup passphrase"
PRIVATE_TEXT = "private-diary-sentinel"
CATEGORIES = ["diary", "practiceLog", "scenes", "plans", "favorites"]


class StaticFiles(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class SyncUITest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        stack = ExitStack()
        cls.addClassCleanup(stack.close)
        cls.tempdir = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        static = ThreadingHTTPServer(("127.0.0.1", 0), partial(StaticFiles, directory=str(ROOT)))
        threading.Thread(target=static.serve_forever, daemon=True).start()
        stack.callback(static.server_close)
        stack.callback(static.shutdown)
        cls.site = f"http://127.0.0.1:{static.server_port}"

        # Port zero lets the OS assign separate loopback ports to parallel suites.
        log_path = cls.tempdir / "service.log"
        with log_path.open("wb") as log:
            proc = subprocess.Popen(
                [sys.executable, "-B", "-m", "uvicorn", "sync_server:app",
                 "--host", "127.0.0.1", "--port", "0", "--no-access-log"],
                cwd=ROOT, stdout=log, stderr=subprocess.STDOUT,
                env={**os.environ, "EQ_SYNC_DB": str(cls.tempdir / "sync.sqlite3"),
                     "EQ_SYNC_INVITE": INVITE, "EQ_SYNC_ALLOWED_ORIGINS": cls.site},
            )
        stack.callback(cls.stop_service, proc)
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline and proc.poll() is None:
            address = re.search(r"Uvicorn running on (http://127\.0\.0\.1:\d+)", log_path.read_text())
            if address:
                cls.api = address.group(1)
                with urlopen(cls.api + "/sync/health", timeout=2) as response:
                    if json.load(response).get("registration_open"):
                        break
            time.sleep(0.05)
        else:
            raise RuntimeError("Local sync service startup failed: " + log_path.read_text())
        driver = stack.enter_context(sync_playwright())
        cls.browser = driver.chromium.launch(executable_path=shutil.which("chromium"))
        stack.callback(cls.browser.close)

    @staticmethod
    def stop_service(process):
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()

    def setUp(self):
        self.requests = []
        self.dialogs = []
        self.errors = []
        self.username = "learner-" + uuid.uuid4().hex[:12]
        self.addCleanup(self.assert_no_errors)

    def assert_no_errors(self):
        self.assertEqual(self.errors, [])

    def device(self, width=1280):
        context = self.browser.new_context(viewport={"width": width, "height": 850})
        self.addCleanup(context.close)
        allowed = {urlsplit(self.site).netloc, urlsplit(self.api).netloc}

        def local_only(route):
            if urlsplit(route.request.url).netloc in allowed:
                route.continue_()
            else:
                self.errors.append("Unexpected network destination: " + route.request.url)
                route.abort()

        context.route("http*/**", local_only)
        page = context.new_page()
        page.on("pageerror", lambda error: self.errors.append(str(error)))
        page.on("request", lambda req: self.requests.append((req.url, req.post_data, req.headers))
                if urlsplit(req.url).netloc == urlsplit(self.api).netloc or
                urlsplit(req.url).path.startswith("/sync/") else None)
        page.set_default_timeout(6500)
        page.goto(self.site)
        return page

    def sync_panel(self, page):
        page.locator('[data-tab="settings"]').first.click()
        page.locator("#settings-sync").click()

    def confirm(self, page, answer=True):
        def respond(dialog):
            self.dialogs.append(dialog.message)
            if answer:
                dialog.accept()
            else:
                dialog.dismiss()
        page.once("dialog", respond)

    def sign_in(self, page, register=False):
        if register:
            page.locator("#sync-register").click()
        page.locator("#sync-base").fill(self.api)
        page.locator("#sync-user").fill(self.username)
        page.locator("#sync-password").fill(PASSWORD)
        if register:
            page.locator("#sync-invite").fill(INVITE)
        page.locator("#sync-submit").click()
        expect(page.locator("#sync-push")).to_be_visible()

    def seed(self, page, label):
        result = page.evaluate("""([label, marker]) => {
            const ts = Date.now();
            const scene = {...SCENARIOS[0], id: 'scene-' + label, title: label, cat: '自定义'};
            const data = {
                diary: [{id: 'diary-' + label, ts, mood: '平静', thought: marker + label}],
                practiceLog: [{id: 'practice-' + label, ts, scenario: label, summary: label}],
                scenes: [scene],
                plans: [{id: 'plan-' + label, ts, skill: 'notice', goal: label, sceneId: scene.id}],
                favorites: [scene.id]
            };
            for (const [key, value] of Object.entries(data)) {
                localStorage.setItem('eq.' + key, JSON.stringify(value));
            }
            return data;
        }""", [label, PRIVATE_TEXT])
        page.reload()
        return result

    def records(self, page):
        return page.evaluate("""keys => Object.fromEntries(keys.map(key =>
            [key, JSON.parse(localStorage.getItem('eq.' + key))]))""", CATEGORIES)

    def set_model(self, page, model="destination-device-model"):
        page.locator('[data-tab="settings"]').first.click()
        page.locator("#cfg-base").fill(self.site + "/model")
        page.locator("#cfg-key").fill(MODEL_KEY + model)
        page.locator("#cfg-model").fill(model)
        page.locator("#cfg-remember").check()
        page.get_by_role("button", name="保存设置", exact=True).click()

    def assert_model(self, page):
        self.assertEqual(page.evaluate("state.cfg.key"), MODEL_KEY + "destination-device-model")
        self.assertEqual(page.evaluate("state.cfg.model"), "destination-device-model")

    def snapshot_request(self, page, selector, method):
        with page.expect_response(lambda res: urlsplit(res.url).path == "/sync/snapshot" and
                                  res.request.method == method) as pending:
            page.locator(selector).click()
        return pending.value

    def test_two_devices_and_account_lifecycle(self):
        source = self.device()
        other = self.device(width=375)
        self.seed(source, "source-first")
        destination = self.seed(other, "other-first")
        self.set_model(source, "source-device-model")
        self.set_model(other)
        self.sync_panel(source)
        self.sync_panel(other)
        self.sign_in(source, register=True)
        self.sign_in(other)
        self.assertEqual(other.evaluate("document.documentElement.scrollWidth"), 375)

        self.confirm(source)
        self.assertEqual(self.snapshot_request(source, "#sync-push", "PUT").status, 200)
        self.confirm(other)
        self.assertEqual(self.snapshot_request(other, "#sync-push", "PUT").status, 409)
        self.assertEqual(self.records(other), destination)
        refreshed = self.snapshot_request(other, "#sync-refresh", "GET")
        self.assertEqual(refreshed.status, 200)
        self.assertTrue(refreshed.json()["payload"].startswith("EQ1."))
        self.assertEqual(self.records(other), destination)

        # Declining restore keeps the device data; accepting replaces all five categories.
        self.confirm(other, answer=False)
        with other.expect_event("dialog"):
            other.locator("#sync-pull").click()
        expect(other.locator("#sync-pull")).to_be_enabled()
        self.assertEqual(self.records(other), destination)
        self.confirm(other)
        other.locator("#sync-pull").click()
        expect(other.locator("[data-id=scene-source-first]")).to_have_count(1)
        self.assertEqual(self.records(other), self.records(source))
        self.assert_model(other)
        self.assertGreaterEqual(len(self.dialogs), 4)
        self.assert_wire_privacy()

        other.close()
        self.confirm(source)
        source.locator("#sync-danger summary").click()
        self.assertEqual(self.snapshot_request(source, "#sync-clear", "DELETE").status, 200)
        current = self.snapshot_request(source, "#sync-refresh", "GET").json()
        self.assertIsNone(current["payload"])
        self.assertIn(PRIVATE_TEXT, json.dumps(self.records(source)))

        source.locator("#sync-logout").click()
        expect(source.locator("#sync-submit")).to_be_visible()
        self.sign_in(source)
        if not source.locator("#sync-confirm-password").is_visible():
            source.locator("#sync-danger summary").click()
        source.locator("#sync-confirm-password").fill(PASSWORD)
        self.confirm(source)
        with source.expect_response(lambda res: urlsplit(res.url).path == "/sync/account") as removed:
            source.locator("#sync-remove").click()
        self.assertEqual(removed.value.status, 200)
        expect(source.locator("#sync-submit")).to_be_visible()
        source.locator("#sync-base").fill(self.api)
        source.locator("#sync-user").fill(self.username)
        source.locator("#sync-password").fill(PASSWORD)
        with source.expect_response(lambda res: urlsplit(res.url).path == "/sync/login") as invalid:
            source.locator("#sync-submit").click()
        self.assertEqual(invalid.value.status, 401)
        self.assert_wire_privacy()

    def assert_wire_privacy(self):
        self.assertTrue(self.requests)
        encoded = json.dumps(self.requests, ensure_ascii=False)
        for private in (PRIVATE_TEXT, MODEL_KEY, PASSWORD):
            self.assertNotIn(private, encoded)
        puts = [json.loads(body) for url, body, _ in self.requests
                if body and url.endswith("/sync/snapshot") and "payload" in json.loads(body)]
        self.assertTrue(puts)
        for request in puts:
            self.assertEqual(set(request), {"revision", "payload"})
            self.assertTrue(request["payload"].startswith("EQ1."))

    def test_direct_link_and_legacy_local_records(self):
        page = self.device(width=320)
        page.evaluate("""() => {
            localStorage.setItem('eq.diary', JSON.stringify([{ts:Date.now(),mood:'平静'}]));
            localStorage.setItem('eq.practiceLog', JSON.stringify([{
                ts:Date.now(), scenario:'旧场景', scores:{empathy:80}
            }]));
        }""")
        page.goto(self.site + "/#sync")
        page.reload()
        expect(page.locator("#sync-login")).to_be_visible()
        expect(page.locator("#local-summary strong")).to_have_text(["1", "1", "0", "0", "0"])
        self.assertEqual(page.evaluate("document.documentElement.scrollWidth"), 320)
        self.assertEqual(self.requests, [])
        page.locator("#settings-model").click()
        expect(page.locator("#cfg-model")).to_be_visible()
        page.locator("[data-tab=diary]").click()
        expect(page.locator("#diary-count")).to_have_text("1 篇")

    def test_service_validation_before_credentials(self):
        page = self.device()
        self.sync_panel(page)
        page.locator("#sync-base").fill("http://example.invalid")
        page.locator("#sync-test").click()
        expect(page.locator("#sync-status")).to_contain_text("HTTPS")
        self.assertEqual(self.requests, [])

        # A reachable unrelated service is insufficient to release a login credential.
        page.route(self.site + "/sync/health", lambda route: route.fulfill(json={"ok": True}))
        page.locator("#sync-base").fill(self.site)
        page.locator("#sync-user").fill(self.username)
        page.locator("#sync-password").fill(PASSWORD)
        page.locator("#sync-submit").click()
        expect(page.locator("#sync-status")).to_contain_text("兼容")
        self.assertEqual([urlsplit(url).path for url, _, _ in self.requests], ["/sync/health"])
        self.assertIsNone(self.requests[0][1])
        self.assertNotIn("authorization", self.requests[0][2])

    def test_offline_encrypted_file_restore(self):
        source = self.device()
        other = self.device(width=375)
        expected = self.seed(source, "file-export")
        before = self.seed(other, "local-original")
        self.set_model(source, "source-device-model")
        self.set_model(other)
        self.sync_panel(source)
        self.sync_panel(other)
        source.locator("#backup-password").fill(BACKUP_PASSWORD)
        with source.expect_download() as downloading:
            source.locator("#backup-export").click()
        path = self.tempdir / "export.json"
        downloading.value.save_as(path)
        content = path.read_bytes()
        self.assertTrue(content)
        for private in (BACKUP_PASSWORD, PRIVATE_TEXT, MODEL_KEY, "scene-file-export"):
            self.assertNotIn(private.encode(), content)

        other.locator("#backup-password").fill("wrong passphrase for this test")
        other.locator("#backup-file").set_input_files(path)
        expect(other.locator("#backup-status")).to_have_class(re.compile("error"))
        self.assertEqual(self.records(other), before)
        self.assert_model(other)
        # Fail the second write, after one category has actually been replaced.
        other.evaluate("""() => {
            window.restoreWrites = 0;
            const write = Storage.prototype.setItem;
            Storage.prototype.setItem = function(key, value) {
                if (++window.restoreWrites === 2) {
                    Storage.prototype.setItem = write;
                    throw new DOMException('Test quota exhausted', 'QuotaExceededError');
                }
                return write.call(this, key, value);
            };
        }""")
        other.locator("#backup-password").fill(BACKUP_PASSWORD)
        self.confirm(other)
        other.locator("#backup-file").set_input_files(path)
        expect(other.locator("#backup-status")).to_contain_text("恢复失败")
        self.assertEqual(other.evaluate("window.restoreWrites"), 2)
        self.assertEqual(self.records(other), before)
        self.assert_model(other)

        other.locator("#backup-password").fill(BACKUP_PASSWORD)
        self.confirm(other)
        other.locator("#backup-file").set_input_files(path)
        expect(other.locator("[data-id=scene-file-export]")).to_have_count(1)
        self.assertEqual(self.records(other), expected)
        self.assert_model(other)
        self.assertEqual(self.requests, [])


if __name__ == "__main__":
    unittest.main()
