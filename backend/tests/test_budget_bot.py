from datetime import timedelta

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
        self.edits = []
        self._next_id = 100

    def send_message(self, chat_id, text, reply_markup=None):
        self._next_id += 1
        self.sent.append((chat_id, text, reply_markup))
        return {"ok": True, "result": {"message_id": self._next_id}}

    def edit_message_text(self, chat_id, message_id, text, reply_markup=None):
        self.edits.append((chat_id, message_id, text, reply_markup))
        return {"ok": True}

    def answer_callback_query(self, *a, **k):
        return {"ok": True}


@pytest.fixture()
def admin(db):
    user = db.scalar(select(User))
    user.telegram_chat_id = str(CHAT)
    db.commit()
    return user


def _msg(text, msg_id=1):
    return {"message": {"chat": {"id": CHAT}, "text": text, "message_id": msg_id}}


def test_budget_is_readonly_in_bot(db, admin):
    makan = db.scalar(
        select(Category).where(Category.user_id == admin.id, Category.name == "Makan")
    )
    tg = FakeTG()
    handle_update(_msg("/budget makan 900rb"), db, tg)
    assert "Rencana" in tg.sent[-1][1]
    db.refresh(makan)
    assert makan.monthly_budget is None  # setting budgets moved to web


def test_budget_show_remaining_without_safe_to_spend(db, admin):
    set_budget(db, None, 2000000, admin.id, None)
    makan = db.scalar(
        select(Category).where(Category.user_id == admin.id, Category.name == "Makan")
    )
    set_budget(db, makan.id, 900000, admin.id, None)
    _spend(db, admin.id, 150000, now_local(), makan.id)

    tg = FakeTG()
    handle_update(_msg("/budget"), db, tg)
    text = tg.sent[-1][1]
    assert "Budget" in text
    assert "Sisa total" in text
    assert "Makan" in text and "sisa Rp750.000" in text
    assert "Aman jajan" not in text


def test_siklus_redirects_to_web(db, admin):
    tg = FakeTG()
    handle_update(_msg("/siklus 5"), db, tg)
    assert "Rencana" in tg.sent[-1][1]
    db.refresh(admin)
    assert "cycle_start_day" not in (admin.settings or {})


def test_quickadd_appends_category_budget_remaining(db, admin):
    makan = db.scalar(
        select(Category).where(Category.user_id == admin.id, Category.name == "Makan")
    )
    set_budget(db, makan.id, 500000, admin.id, None)
    tg = FakeTG()
    handle_update(_msg("makan 15k"), db, tg)
    reply = tg.sent[0][1]
    assert "Sisa budget Makan" in reply
    assert "Rp485.000" in reply
    assert "Aman jajan" not in reply


def _spend(db, uid, amount, when, category_id=None):
    db.add(Transaction(
        user_id=uid, amount=amount, type="expense",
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
    assert "Aman jajan" not in text


def test_budget_shows_exhaust_and_reserved(db, admin):
    set_budget(db, None, 1000000, admin.id, None)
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
