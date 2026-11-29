"""Tests for M20 — Notifications, Pengaturan (sessions, full export) and hardening (S5–S10, M4, U1)."""

from datetime import datetime, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from app.bot.dispatcher import handle_update
from app.main import app
from app.models import Receipt, Transaction, User
from app.services.alerts import check_budget_alerts
from app.services.budget import set_budget


def test_budget_alert_creates_notification_and_mark_read(auth_client, db, uid):
    """M20 Done when: a budget alert at 80% appears under the bell and can be marked read."""
    makan = next(c["id"] for c in auth_client.get("/categories").json() if c["name"] == "Makan")
    set_budget(db, makan, 100_000, uid, None)
    r = auth_client.post(
        "/transactions",
        json={"amount": 85_000, "type": "expense", "category_id": makan},
    )
    assert r.status_code == 201

    msgs = check_budget_alerts(db, uid)
    assert len(msgs) >= 1

    notif = auth_client.get("/notifications").json()
    assert notif["unread"] >= 1
    assert any("Makan" in it["title"] for it in notif["items"])

    assert auth_client.post("/notifications/read", json={}).status_code == 204
    assert auth_client.get("/notifications").json()["unread"] == 0


def test_goal_reached_creates_notification(auth_client):
    g = auth_client.post("/goals", json={"name": "Sepeda", "target_amount": 500_000}).json()
    r = auth_client.post(f"/goals/{g['id']}/contribute", json={"amount": 500_000})
    assert r.status_code == 200
    items = auth_client.get("/notifications").json()["items"]
    assert any("Sepeda" in it["title"] for it in items)


def test_sessions_list_and_logout_all_ends_other_devices(make_client):
    """M20 Done when: 'Keluar dari semua perangkat' ends other sessions and keeps this one."""
    c1 = make_client("admin", "admin123")
    c2 = make_client("admin", "admin123")

    sessions = c1.get("/auth/sessions").json()
    assert len(sessions) == 2
    assert sum(1 for s in sessions if s["current"]) == 1

    assert c1.post("/auth/logout-all").status_code == 204
    assert c1.get("/auth/me").status_code == 200
    assert c2.get("/auth/me").status_code == 401


def test_security_headers_and_csp(auth_client):
    """M20 Done when: responses carry CSP and security headers (S5)."""
    r = auth_client.get("/health")
    assert r.status_code == 200
    assert "default-src 'self'" in r.headers["content-security-policy"]
    assert "object-src 'none'" in r.headers["content-security-policy"]
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"
    assert r.headers["referrer-policy"] == "same-origin"


def test_csv_formula_escaping_and_full_json_export(auth_client):
    """M20 Done when: an exported description starting with '=' opens as text (S8); full JSON works."""
    assert auth_client.post(
        "/transactions",
        json={"amount": 10_000, "type": "expense", "description": "=CMD|'/C calc'!A0", "note": "+1+1"},
    ).status_code == 201

    csv_text = auth_client.get("/export").text
    assert "'=CMD|'/C calc'!A0" in csv_text
    assert "'+1+1" in csv_text

    full = auth_client.get("/export/all")
    assert full.status_code == 200
    data = full.json()
    assert data["username"] == "admin"
    assert len(data["transactions"]) == 1
    assert len(data["accounts"]) >= 1
    assert len(data["categories"]) >= 1


def test_upload_magic_bytes_and_size_limit(auth_client, monkeypatch):
    """S9: non-image files rejected (422) and oversized uploads rejected while streaming (413)."""
    bad = auth_client.post(
        "/transactions/ocr",
        files={"file": ("evil.jpg", b"<script>alert(1)</script>", "image/jpeg")},
    )
    assert bad.status_code == 422

    monkeypatch.setattr("app.api.transactions.settings.ocr_max_image_mb", 1)
    big = auth_client.post(
        "/transactions/ocr",
        files={"file": ("huge.jpg", b"\xff\xd8\xff" + b"0" * (1024 * 1024 + 10), "image/jpeg")},
    )
    assert big.status_code == 413


def test_delete_user_cleans_receipt_photos(auth_client, db, tmp_path):
    """S7: deleting a user removes their receipt photo files from disk."""
    created = auth_client.post(
        "/admin/users", json={"username": "sementara", "password": "password123"}
    ).json()
    photo = tmp_path / "struk.jpg"
    photo.write_bytes(b"\xff\xd8\xfftest")
    db.add(Receipt(user_id=created["id"], file_path=str(photo), ocr_status="done"))
    db.commit()
    assert photo.exists()

    assert auth_client.delete(f"/admin/users/{created['id']}").status_code == 204
    assert not photo.exists()


def test_string_bounds_and_bot_copy(auth_client, db):
    """M4 string bounds enforced and U1 bot copy says Pengaturan, not Kelola."""
    assert auth_client.post("/transactions/quick", json={"text": "a" * 300}).status_code == 422

    sent = []

    class FakeTG:
        def send_message(self, chat_id, text, reply_markup=None):
            sent.append(text)

    handle_update({"message": {"chat": {"id": 9999}, "text": "makan 15k"}}, db, FakeTG())
    assert "Pengaturan" in sent[-1]
    assert "Kelola" not in sent[-1]
