"""Cookie sessions (D-30, D-39) and the Origin check."""

from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.security import origin_allowed
from app.models import UserSession
from app.services.sessions import SESSION_LIFETIME

_ADMIN = {"username": "admin", "password": "admin123"}


def _sessions() -> list[UserSession]:
    with SessionLocal() as s:
        return list(s.scalars(select(UserSession)))


def _new_bob(auth_client) -> int:
    r = auth_client.post("/admin/users", json={"username": "bob", "password": "bobpass123"})
    assert r.status_code == 201, r.text
    return r.json()["id"]


# --- the cookie ---

def test_login_sets_a_hardened_cookie_and_no_token_in_the_body(client):
    r = client.post("/auth/login", data=_ADMIN)
    assert r.status_code == 204
    assert r.content == b""
    cookie = r.headers["set-cookie"].lower()
    assert "tomo_session=" in cookie
    assert "httponly" in cookie
    assert "secure" in cookie
    assert "samesite=lax" in cookie
    assert "path=/" in cookie
    assert f"max-age={int(SESSION_LIFETIME.total_seconds())}" in cookie
    assert SESSION_LIFETIME == timedelta(days=30)


def test_database_holds_only_the_hash(auth_client):
    token = auth_client.cookies.get("tomo_session")
    assert token
    (row,) = _sessions()
    assert row.token_hash != token
    assert token not in row.token_hash
    assert len(row.token_hash) == 64  # sha256 hex


def test_no_cookie_is_401(client):
    r = client.get("/auth/me")
    assert r.status_code == 401
    assert "www-authenticate" not in r.headers


def test_garbage_cookie_is_401(client):
    client.cookies.set("tomo_session", "not-a-real-token")
    assert client.get("/auth/me").status_code == 401


def test_expired_session_is_401_and_deleted(auth_client):
    with SessionLocal() as s:
        row = s.scalars(select(UserSession)).one()
        row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        s.commit()
    assert auth_client.get("/auth/me").status_code == 401
    assert _sessions() == []


def test_login_cleans_up_the_users_expired_rows(auth_client, make_client):
    with SessionLocal() as s:
        row = s.scalars(select(UserSession)).one()
        old_hash = row.token_hash
        row.expires_at = datetime.now(timezone.utc) - timedelta(days=1)
        s.commit()
    make_client("admin", "admin123")
    hashes = {r.token_hash for r in _sessions()}
    assert old_hash not in hashes and len(hashes) == 1


def test_logout_ends_the_session(auth_client):
    assert auth_client.get("/auth/me").status_code == 200
    token = auth_client.cookies.get("tomo_session")
    r = auth_client.post("/auth/logout")
    assert r.status_code == 204
    assert _sessions() == []
    # the old cookie is dead on the server, not only removed from the jar
    auth_client.cookies.set("tomo_session", token)
    assert auth_client.get("/auth/me").status_code == 401


def test_logout_requires_a_session(client):
    assert client.post("/auth/logout").status_code == 401


# --- revocation ---

def test_change_password_keeps_this_session_and_ends_the_others(auth_client, make_client):
    other = make_client("admin", "admin123")
    assert other.get("/auth/me").status_code == 200
    r = auth_client.post(
        "/auth/change-password",
        json={"old_password": "admin123", "new_password": "rahasia-baru-123"},
    )
    assert r.status_code == 204
    assert auth_client.get("/auth/me").status_code == 200
    assert other.get("/auth/me").status_code == 401


def test_admin_reset_ends_all_sessions_of_the_target(auth_client, make_client):
    bob_id = _new_bob(auth_client)
    b1 = make_client("bob", "bobpass123")
    b2 = make_client("bob", "bobpass123")
    r = auth_client.patch(f"/admin/users/{bob_id}", json={"password": "newpass123"})
    assert r.status_code == 200
    assert b1.get("/auth/me").status_code == 401
    assert b2.get("/auth/me").status_code == 401
    assert auth_client.get("/auth/me").status_code == 200  # the admin's own stays


def test_admin_patch_without_password_keeps_sessions(auth_client, make_client):
    bob_id = _new_bob(auth_client)
    b1 = make_client("bob", "bobpass123")
    auth_client.patch(f"/admin/users/{bob_id}", json={"unlink_telegram": True})
    assert b1.get("/auth/me").status_code == 200


def test_deleting_a_user_deletes_its_sessions(auth_client, make_client):
    bob_id = _new_bob(auth_client)
    b1 = make_client("bob", "bobpass123")
    assert len(_sessions()) == 2
    assert auth_client.delete(f"/admin/users/{bob_id}").status_code == 204
    assert [s.user_id for s in _sessions()] != [bob_id]
    assert len(_sessions()) == 1  # only the admin's
    assert b1.get("/auth/me").status_code == 401


# --- Origin check ---

def test_post_without_origin_is_403(auth_client):
    # An empty value counts as missing; the client's default header is overridden.
    r = auth_client.post("/auth/logout", headers={"Origin": ""})
    assert r.status_code == 403
    assert "asal permintaan" in r.json()["detail"]
    assert auth_client.get("/auth/me").status_code == 200  # nothing happened


def test_wrong_and_null_origin_are_403(auth_client):
    for origin in ("https://evil.example", "null", "http://testserver"):
        r = auth_client.post("/auth/logout", headers={"Origin": origin})
        assert r.status_code == 403, origin
    assert len(_sessions()) == 1


def test_every_state_changing_method_is_checked(auth_client):
    bad = {"Origin": "https://evil.example"}
    assert auth_client.post("/transactions", json={}, headers=bad).status_code == 403
    assert auth_client.put("/transactions/1", json={}, headers=bad).status_code == 403
    assert auth_client.patch("/transactions/1", json={}, headers=bad).status_code == 403
    assert auth_client.delete("/transactions/1", headers=bad).status_code == 403


def test_get_needs_no_origin(auth_client):
    assert auth_client.get("/auth/me", headers={"Origin": ""}).status_code == 200


def test_login_itself_is_origin_checked(client):
    r = client.post("/auth/login", data=_ADMIN, headers={"Origin": "https://evil.example"})
    assert r.status_code == 403
    assert _sessions() == []


def test_telegram_webhook_is_not_blocked_by_the_origin_check(client, monkeypatch):
    # The secret is what authenticates the webhook; with it set, only the
    # (absent) Origin must not matter.
    monkeypatch.setattr(settings, "telegram_webhook_secret", "s3cret")
    r = client.post(
        "/telegram/webhook",
        json={},
        headers={"Origin": "", "X-Telegram-Bot-Api-Secret-Token": "s3cret"},
    )
    assert r.status_code == 200


def test_no_cors_headers_for_a_foreign_origin(client):
    r = client.get("/health", headers={"Origin": "https://evil.example"})
    assert r.status_code == 200
    assert "access-control-allow-origin" not in r.headers
    pre = client.options(
        "/transactions",
        headers={
            "Origin": "https://evil.example",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert "access-control-allow-origin" not in pre.headers


# --- origin_allowed (pure) ---

def test_origin_allowed_in_production():
    pub = "https://tomo.sanca.site"
    assert origin_allowed("https://tomo.sanca.site", pub)
    assert origin_allowed("https://tomo.sanca.site", pub + "/")  # trailing slash in the setting
    assert not origin_allowed(None, pub)
    assert not origin_allowed("", pub)
    assert not origin_allowed("null", pub)
    assert not origin_allowed("https://evil.example", pub)
    assert not origin_allowed("http://tomo.sanca.site", pub)
    assert not origin_allowed("https://tomo.sanca.site.evil.example", pub)
    # localhost is only a development convenience
    assert not origin_allowed("http://localhost:5173", pub)
    assert not origin_allowed("http://127.0.0.1:8000", pub)


def test_origin_allowed_in_development():
    assert origin_allowed("http://localhost:5173", "")
    assert origin_allowed("http://localhost", "")
    assert origin_allowed("http://127.0.0.1:8000", "")
    assert not origin_allowed(None, "")
    assert not origin_allowed("null", "")
    assert not origin_allowed("http://localhost.evil.com", "")
    assert not origin_allowed("http://localhost.evil.com:5173", "")
    assert not origin_allowed("http://evil.com/localhost", "")
    assert not origin_allowed("https://localhost:5173", "")
    assert not origin_allowed("http://localhost:5173/path", "")
    assert not origin_allowed("http://localhost:abc", "")
    assert not origin_allowed("http://user@localhost:5173", "")
    assert not origin_allowed("https://tomo.sanca.site", "")
