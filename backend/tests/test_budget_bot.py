from datetime import timedelta
from decimal import Decimal

import pytest
from sqlalchemy import select

from app.bot.dispatcher import handle_update
from app.core.clock import now_local
from app.models import Category, Transaction, User
from app.services.budget import set_budget

CHAT = 123


class FakeTG:
    def __init__(self):
        self.sent = []

    def send_message(self, chat_id, text, reply_markup=None):
        self.sent.append((chat_id, text, reply_markup))
        return {"ok": True}

    def edit_message_text(self, *a, **k):
        return {"ok": True}

    def answer_callback_query(self, *a, **k):
        return {"ok": True}


@pytest.fixture()
def admin(db):
    user = db.scalar(select(User))
    user.telegram_chat_id = str(CHAT)
    db.commit()
    return user


def _msg(text):
    return {"message": {"chat": {"id": CHAT}, "text": text, "message_id": 1}}


def test_budget_set_category(db, admin):
    tg = FakeTG()
    handle_update(_msg("/budget makan 900rb"), db, tg)
    assert "di-set" in tg.sent[-1][1]
    makan = db.scalar(
        select(Category).where(Category.user_id == admin.id, Category.name == "Makan")
    )
    assert makan.monthly_budget == Decimal(900000)


def test_budget_set_total_and_show(db, admin):
    tg = FakeTG()
    handle_update(_msg("/budget total 2jt"), db, tg)
    assert "di-set" in tg.sent[-1][1]
    handle_update(_msg("/budget"), db, tg)
    text = tg.sent[-1][1]
    assert "Budget" in text and "Total" in text


def test_budget_unknown_category(db, admin):
    tg = FakeTG()
    handle_update(_msg("/budget xyz 100rb"), db, tg)
    assert "tak ketemu" in tg.sent[-1][1]


def test_siklus_set_and_show(db, admin):
    tg = FakeTG()
    handle_update(_msg("/siklus 5"), db, tg)
    assert "tanggal 5" in tg.sent[-1][1]
    db.refresh(admin)
    assert (admin.settings or {}).get("cycle_start_day") == 5
    # tanpa argumen → tampilkan yang berlaku
    handle_update(_msg("/siklus"), db, tg)
    assert "tanggal 5" in tg.sent[-1][1]


def test_siklus_reset_to_calendar(db, admin):
    from app.services.budget import set_cycle_start_day
    set_cycle_start_day(db, admin.id, 5)
    tg = FakeTG()
    handle_update(_msg("/siklus 1"), db, tg)
    assert "bulan kalender" in tg.sent[-1][1]
    db.refresh(admin)
    assert "cycle_start_day" not in (admin.settings or {})


def test_siklus_invalid(db, admin):
    tg = FakeTG()
    handle_update(_msg("/siklus 40"), db, tg)
    assert "28" in tg.sent[-1][1]


def test_quickadd_appends_safe_to_spend(db, admin):
    set_budget(db, None, Decimal(2000000), admin.id, None)
    tg = FakeTG()
    handle_update(_msg("makan 15k"), db, tg)
    assert any("Aman jajan" in s[1] for s in tg.sent)


def _spend(db, uid, amount, when, category_id=None):
    db.add(Transaction(
        user_id=uid, amount=Decimal(amount), type="expense",
        category_id=category_id, occurred_at=when,
    ))
    db.commit()


def test_bulan_includes_comparison_with_driver(db, admin):
    now = now_local()
    jajan = db.scalar(
        select(Category).where(Category.user_id == admin.id, Category.name == "Jajan")
    )
    prev = now.replace(day=1) - timedelta(days=1)  # bulan lalu
    _spend(db, admin.id, 100000, prev, jajan.id)
    _spend(db, admin.id, 250000, now, jajan.id)  # naik tajam bulan ini

    tg = FakeTG()
    handle_update(_msg("/bulan"), db, tg)
    text = tg.sent[-1][1]
    assert "lebih boros" in text and "terutama di Jajan" in text


def test_budget_shows_exhaust_and_reserved(db, admin):
    set_budget(db, None, Decimal(1000000), admin.id, None)
    _spend(db, admin.id, 300000, now_local())
    tg = FakeTG()
    handle_update(_msg("/budget"), db, tg)
    assert "habis ~tgl" in tg.sent[-1][1]


def test_budget_projection_without_budget(db, admin):
    _spend(db, admin.id, 300000, now_local())
    tg = FakeTG()
    handle_update(_msg("/budget"), db, tg)
    assert "Proyeksi" in tg.sent[-1][1]


def test_export_csv(auth_client):
    makan = next(c for c in auth_client.get("/categories").json() if c["name"] == "Makan")["id"]
    auth_client.post(
        "/transactions",
        json={"amount": 15000, "type": "expense", "category_id": makan, "description": "nasi goreng"},
    )
    resp = auth_client.get("/export")
    assert resp.status_code == 200
    assert "text/csv" in resp.headers["content-type"]
    body = resp.text
    assert "tanggal" in body and "nasi goreng" in body
