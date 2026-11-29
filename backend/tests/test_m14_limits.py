"""M14: webhook fails closed (S1), /link code and attempt limit (S2), login limits (S6)."""

from datetime import timedelta
from types import SimpleNamespace

import pytest
from sqlalchemy import select

from app.api import auth
from app.bot import dispatcher
from app.bot.dispatcher import handle_update
from app.core.clock import now_local
from app.core.config import settings
from app.models import User

HEADER = "X-Telegram-Bot-Api-Secret-Token"


# --- S1: webhook -------------------------------------------------------------


def test_webhook_refuses_everything_when_no_secret_is_configured(client, monkeypatch):
    monkeypatch.setattr(settings, "telegram_webhook_secret", "")
    assert client.post("/telegram/webhook", json={}).status_code == 403
    # An empty header must not match an empty secret.
    assert client.post("/telegram/webhook", json={}, headers={HEADER: ""}).status_code == 403


def test_webhook_wrong_or_missing_secret_is_403(client, monkeypatch):
    monkeypatch.setattr(settings, "telegram_webhook_secret", "right")
    assert client.post("/telegram/webhook", json={}, headers={HEADER: "wrong"}).status_code == 403
    assert client.post("/telegram/webhook", json={}).status_code == 403


def test_webhook_right_secret_is_200(client, monkeypatch):
    monkeypatch.setattr(settings, "telegram_webhook_secret", "right")
    r = client.post("/telegram/webhook", json={}, headers={HEADER: "right"})
    assert r.status_code == 200


# --- S2: /link ---------------------------------------------------------------


class FakeTG:
    def __init__(self):
        self.sent = []

    def send_message(self, chat_id, text, reply_markup=None):
        self.sent.append((chat_id, text))
        return {"ok": True}


def _msg(text, chat):
    return {"message": {"chat": {"id": chat}, "text": text}}


def _set_code(db, code):
    user = db.scalar(select(User))
    user.settings = {
        "link_code": code,
        "link_expires": (now_local() + timedelta(minutes=5)).isoformat(),
    }
    db.commit()
    return user


def test_link_code_is_10_chars_from_the_unambiguous_alphabet(auth_client):
    for _ in range(20):
        code = auth_client.post("/auth/telegram/link-code").json()["code"]
        assert len(code) == 10
        assert set(code) <= set(auth.LINK_CODE_ALPHABET)
    assert not set("0O1IL") & set(auth.LINK_CODE_ALPHABET)


def test_link_accepts_lowercase_spaces_and_hyphens(db):
    user = _set_code(db, "ABCDEFGHJK")
    tg = FakeTG()
    handle_update(_msg("/link abcde-fgh jk", 555), db, tg)
    db.refresh(user)
    assert user.telegram_chat_id == "555"
    assert "Terhubung" in tg.sent[0][1]


def test_link_start_deep_link_also_works(db):
    user = _set_code(db, "ABCDEFGHJK")
    handle_update(_msg("/start ABCDEFGHJK", 556), db, FakeTG())
    db.refresh(user)
    assert user.telegram_chat_id == "556"


def test_five_failures_lock_the_chat_even_for_the_right_code(db):
    user = _set_code(db, "ABCDEFGHJK")
    tg = FakeTG()
    for _ in range(5):
        handle_update(_msg("/link SALAHSALAH", 777), db, tg)
    assert all("tidak valid" in m[1] for m in tg.sent)
    handle_update(_msg("/link ABCDEFGHJK", 777), db, tg)
    assert "Terlalu banyak percobaan" in tg.sent[-1][1]
    db.refresh(user)
    assert user.telegram_chat_id is None
    # Another chat is not affected.
    handle_update(_msg("/link ABCDEFGHJK", 778), db, tg)
    db.refresh(user)
    assert user.telegram_chat_id == "778"


def test_link_lock_expires_with_the_window(db, monkeypatch):
    user = _set_code(db, "ABCDEFGHJK")
    now = [1000.0]
    monkeypatch.setattr(dispatcher, "time", SimpleNamespace(monotonic=lambda: now[0]))
    tg = FakeTG()
    for _ in range(5):
        handle_update(_msg("/link SALAHSALAH", 779), db, tg)
    handle_update(_msg("/link ABCDEFGHJK", 779), db, tg)
    assert "Terlalu banyak" in tg.sent[-1][1]
    now[0] += dispatcher._LINK_WINDOW_SECONDS + 1
    handle_update(_msg("/link ABCDEFGHJK", 779), db, tg)
    db.refresh(user)
    assert user.telegram_chat_id == "779"
    assert "779" not in dispatcher._link_fails  # success clears the record


def test_link_failure_table_is_bounded(monkeypatch):
    monkeypatch.setattr(dispatcher, "_LINK_MAX_CHATS", 3)
    for i in range(5):
        dispatcher._link_record_fail(str(i), 1.0)
    assert list(dispatcher._link_fails) == ["2", "3", "4"]


# --- S6: login limits --------------------------------------------------------


def _login(client, user, password="x"):
    return client.post("/auth/login", data={"username": user, "password": password})


def test_login_locks_per_username(client):
    for _ in range(5):
        assert _login(client, "victim").status_code == 401
    assert _login(client, "victim").status_code == 429
    assert _login(client, "someone-else").status_code == 401


def test_login_locks_per_ip_across_usernames(client):
    for i in range(20):
        assert _login(client, f"user{i}").status_code == 401
    r = _login(client, "brand-new-name")
    assert r.status_code == 429
    # Even the real password is refused while the IP is locked.
    assert _login(client, "admin", "admin123").status_code == 429


def test_login_window_expiry_unlocks(client, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(auth, "time", SimpleNamespace(monotonic=lambda: now[0]))
    for _ in range(5):
        _login(client, "victim")
    assert _login(client, "victim").status_code == 429
    now[0] += auth._LOGIN_WINDOW_SECONDS + 1
    assert _login(client, "victim").status_code == 401


def test_login_success_clears_username_but_not_ip(client):
    for _ in range(3):
        _login(client, "admin")
    assert len(auth._login_fails["admin"]) == 3
    assert _login(client, "admin", "admin123").status_code == 204
    assert "admin" not in auth._login_fails
    assert len(auth._login_fails_ip["testclient"]) == 3


def test_login_tables_are_bounded_and_evict_the_oldest(monkeypatch):
    monkeypatch.setattr(auth, "_LOGIN_MAX_KEYS", 3)
    table: dict[str, list[float]] = {}
    for i in range(5):
        auth._record_fail(table, f"k{i}", 1.0)
    assert list(table) == ["k2", "k3", "k4"]
    auth._record_fail(table, "k3", 2.0)  # existing key: no eviction
    assert list(table) == ["k2", "k3", "k4"]
