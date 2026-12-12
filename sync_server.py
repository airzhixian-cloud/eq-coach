"""Single-worker EQ Coach service. Only opaque, client-encrypted snapshots are stored."""

import base64
import hashlib
import os
import re
import secrets
import sqlite3
import threading
from collections import deque
from contextlib import asynccontextmanager, closing, contextmanager
from datetime import datetime, timezone
from pathlib import Path
from time import monotonic, time

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator
from starlette.datastructures import Headers, MutableHeaders


MAX_PAYLOAD = 4 * 1024 * 1024
SESSION_SECONDS = 7 * 24 * 3600
DEFAULT_ORIGINS = (
    r"https://airzhixian-cloud\.github\.io|"
    r"https?://(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?"
)


class RequestPolicy:
    """Reject disallowed browser writes and bound even chunked bodies before parsing."""

    def __init__(self, app, origins):
        self.app = app
        self.origins = re.compile(origins)

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = Headers(scope=scope)
        if "origin" in headers and not self.origins.fullmatch(headers["origin"]):
            return await JSONResponse({"detail": "Forbidden origin"}, 403)(scope, receive, send)
        upload = scope["method"] == "PUT" and scope["path"] == "/sync/snapshot"
        limit = 5 * 1024 * 1024 if upload else 8192
        try:
            length = int(headers.get("content-length", "0"))
        except ValueError:
            length = -1
        if length < 0 or length > limit:
            return await JSONResponse({"detail": "Invalid size"}, 413)(scope, receive, send)

        async def bounded_receive():
            nonlocal limit
            message = await receive()
            limit -= len(message.get("body", b""))
            if limit < 0:
                raise HTTPException(413)
            return message

        async def no_cache(message):
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message)["Cache-Control"] = "no-store"
            await send(message)

        await self.app(scope, bounded_receive, no_cache)


def decode(value):
    raw = base64.b64decode(value, validate=True)
    if base64.b64encode(raw).decode() != value:
        raise ValueError("Invalid encoding")
    return raw


class Credential(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    password: str = Field(min_length=44, max_length=44)

    @field_validator("password")
    @classmethod
    def check_password(cls, value):
        if len(decode(value)) != 32:
            raise ValueError("Invalid credential")
        return value


class Login(Credential):
    username: str = Field(pattern=r"^[a-zA-Z0-9_-]{3,32}$")

    @field_validator("username")
    @classmethod
    def normalize(cls, value):
        return value.lower()


class Registration(Login):
    invite: str = Field(max_length=256)


class Version(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    revision: int = Field(ge=0, lt=2**53)


class Upload(Version):
    payload: str

    @field_validator("payload")
    @classmethod
    def check_envelope(cls, value):
        if len(value) > MAX_PAYLOAD:
            raise HTTPException(413)
        prefix, iv, ciphertext = value.split(".", 2)
        if prefix != "EQ1" or len(decode(iv)) != 12 or len(decode(ciphertext)) <= 16:
            raise ValueError("Invalid envelope")
        return value


class Attempts:
    """Rolling five-minute budget for a single server process."""

    def __init__(self):
        self.rows = deque()
        self.lock = threading.Lock()

    def record(self, request, username, registration=False):
        ip = request.client.host if request.client else ""
        with self.lock:
            now = monotonic()
            while self.rows and self.rows[0][0] <= now - 300:
                self.rows.popleft()
            if (len(self.rows) >= 300
                    or sum(u == username for _, u, _, _ in self.rows) >= 10
                    or sum(h == ip for _, _, h, _ in self.rows) >= 30
                    or registration and sum(h == ip and r for _, _, h, r in self.rows) >= 5):
                raise HTTPException(429)
            self.rows.append((now, username, ip, registration))


def verifier(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=3,
                          maxmem=64 * 1024 * 1024, dklen=32)


def verify(db, username, password):
    row = db.execute("SELECT auth_salt, verifier FROM eq_accounts WHERE username=?",
                     (username,)).fetchone()
    # Do the same expensive work for unknown accounts.
    value = verifier(password, row["auth_salt"] if row else bytes(16))
    if not row or not secrets.compare_digest(row["verifier"], value):
        raise HTTPException(401)


def token_hash(token):
    return hashlib.sha256(token.encode()).digest()


def issue_session(db, username):
    now = int(time())
    token = secrets.token_urlsafe(32)
    db.execute("DELETE FROM eq_sessions WHERE expires_at<=?", (now,))
    db.execute("INSERT INTO eq_sessions VALUES (?,?,?)",
               (token_hash(token), username, now + SESSION_SECONDS))
    salt = db.execute("SELECT salt FROM eq_accounts WHERE username=?", (username,)).fetchone()[0]
    return {"username": username, "token": token, "salt": salt}


def authenticate(db, request):
    kind, _, token = request.headers.get("authorization", "").partition(" ")
    if kind.lower() != "bearer" or len(token) != 43:
        raise HTTPException(401)
    digest = token_hash(token)
    row = db.execute("SELECT username FROM eq_sessions WHERE digest=? AND expires_at>?",
                     (digest, int(time()))).fetchone()
    if not row:
        raise HTTPException(401)
    return row["username"], digest


def create_app():
    path = Path(os.getenv("EQ_SYNC_DB") or "~/.local/share/eq-coach/sync.sqlite3").expanduser()
    invite = os.getenv("EQ_SYNC_INVITE", "")
    if len(invite) > 256:
        raise ValueError("EQ_SYNC_INVITE must have at most 256 characters")
    invitation = invite.encode()
    allowed = os.getenv("EQ_SYNC_ALLOWED_ORIGINS", "").split(",")
    origins = "|".join(re.escape(s.strip()) for s in allowed if s.strip()) or DEFAULT_ORIGINS
    attempts = Attempts()

    @contextmanager
    def database(write=False):
        with closing(sqlite3.connect(path)) as db, db:
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA foreign_keys=ON")
            # Serialize session checks with their writes, including account deletion.
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield db

    @asynccontextmanager
    async def lifespan(_):
        path.parent.mkdir(parents=True, mode=0o700, exist_ok=True)
        path.touch(mode=0o600, exist_ok=True)
        with database() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS eq_accounts (
                    username TEXT PRIMARY KEY, auth_salt BLOB NOT NULL, verifier BLOB NOT NULL,
                    salt TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
                    payload TEXT, updated_at TEXT
                );
                CREATE TABLE IF NOT EXISTS eq_sessions (
                    digest BLOB PRIMARY KEY, username TEXT NOT NULL
                        REFERENCES eq_accounts(username) ON DELETE CASCADE,
                    expires_at INTEGER NOT NULL
                );
            """)
        yield

    api = FastAPI(lifespan=lifespan, openapi_url=None, redirect_slashes=False)
    api.add_middleware(RequestPolicy, origins=origins)
    api.add_middleware(CORSMiddleware, allow_origin_regex=origins,
                       allow_methods=["GET", "POST", "PUT", "DELETE"],
                       allow_headers=["Authorization", "Content-Type"])

    @api.exception_handler(RequestValidationError)
    async def invalid_request(_, __):
        # FastAPI's default validation errors would echo submitted secrets.
        return JSONResponse({"detail": "Invalid input"}, 422)

    @api.exception_handler(sqlite3.Error)
    async def unavailable(_, __):
        return JSONResponse({"detail": "Storage unavailable"}, 503)

    @api.get("/sync/health")
    def health():
        with database() as db:
            db.execute("SELECT 1 FROM eq_accounts LIMIT 1")
        return {"ok": True, "app": "eq-coach", "registration_open": bool(invitation)}

    @api.post("/sync/register")
    def register(body: Registration, request: Request):
        attempts.record(request, body.username, registration=True)
        if not invitation or not secrets.compare_digest(invitation, body.invite.encode()):
            raise HTTPException(403)
        salt = base64.b64encode(secrets.token_bytes(16)).decode()
        auth_salt = secrets.token_bytes(16)
        with database(write=True) as db:
            result = db.execute(
                "INSERT OR IGNORE INTO eq_accounts(username, auth_salt, verifier, salt) "
                "VALUES (?,?,?,?)",
                (body.username, auth_salt, verifier(body.password, auth_salt), salt))
            if not result.rowcount:
                raise HTTPException(409)
            return issue_session(db, body.username)

    @api.post("/sync/login")
    def login(body: Login, request: Request):
        attempts.record(request, body.username)
        with database(write=True) as db:
            verify(db, body.username, body.password)
            return issue_session(db, body.username)

    @api.post("/sync/logout")
    def logout(request: Request):
        with database(write=True) as db:
            _, digest = authenticate(db, request)
            db.execute("DELETE FROM eq_sessions WHERE digest=?", (digest,))
            return {"ok": True}

    @api.delete("/sync/account")
    def remove_account(body: Credential, request: Request):
        with database(write=True) as db:
            username, _ = authenticate(db, request)
            attempts.record(request, username)
            verify(db, username, body.password)
            db.execute("DELETE FROM eq_accounts WHERE username=?", (username,))
            return {"ok": True}

    @api.get("/sync/snapshot")
    def snapshot(request: Request):
        with database() as db:
            username, _ = authenticate(db, request)
            return dict(db.execute(
                "SELECT revision, payload, updated_at FROM eq_accounts WHERE username=?",
                (username,)).fetchone())

    def update(request, revision, payload):
        with database(write=True) as db:
            username, _ = authenticate(db, request)
            updated_at = datetime.now(timezone.utc).isoformat()
            result = db.execute(
                "UPDATE eq_accounts SET revision=revision+1, payload=?, updated_at=? "
                "WHERE username=? AND revision=?", (payload, updated_at, username, revision))
            if not result.rowcount:
                raise HTTPException(409)
            return {"revision": revision + 1, "updated_at": updated_at}

    @api.put("/sync/snapshot")
    def upload(body: Upload, request: Request):
        return update(request, body.revision, body.payload)

    @api.delete("/sync/snapshot")
    def clear(body: Version, request: Request):
        return update(request, body.revision, None)

    return api


app = create_app()
