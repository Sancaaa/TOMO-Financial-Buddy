"""Tests for the Telegram bot daily-driver overhaul (D-52):
accounts, transfers, enriched parser/categorizer, multi-line, in-place edits,
receipt split bill & explicit rounding, real-time budget alerts, /saldo, /hariini,
and consolidated morning digest.
"""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.bot.dispatcher import handle_update
from app.core.clock import now_local
from app.models import Account, Category, RecurringTx, Transaction, TransactionRevision, User
from app.services import ocr
from app.services.budget import set_budget
from app.services.categorizer import suggest_category
from app.services.digest import build_daily_digest
from app.services.ledger import account_balance
from app.services.parser import parse_quick_input
from app.services.recurring import run_due_recurring

CHAT = 777


class FakeTG:
    def __init__(self):
        self.sent = []
        self.edits = []
        self.answers = []
        self.file_bytes = b"fake-jpeg-bytes"
        self._next_id = 500

    def send_message(self, chat_id, text, reply_markup=None):
        self._next_id += 1
        self.sent.append((chat_id, text, reply_markup, self._next_id))
        return {"ok": True, "result": {"message_id": self._next_id}}

    def edit_message_text(self, chat_id, message_id, text, reply_markup=None):
        self.edits.append((chat_id, message_id, text, reply_markup))
        return {"ok": True}

    def answer_callback_query(self, cq_id, text=None):
        self.answers.append((cq_id, text))
        return {"ok": True}

    def get_file(self, file_id):
        return f"photos/{file_id}.jpg"

    def download_file(self, file_path):
        return self.file_bytes


@pytest.fixture()
def setup(db):
    user = db.scalar(select(User))
    user.telegram_chat_id = str(CHAT)
    bca = Account(user_id=user.id, name="BCA", type="bank", opening_balance=1_000_000)
    qris = Account(user_id=user.id, name="QRIS", type="ewallet", opening_balance=200_000)
    card = Account(user_id=user.id, name="Card", type="bank", opening_balance=500_000)
    archived = Account(
        user_id=user.id, name="OldBank", type="bank", opening_balance=999_000,
        archived_at=datetime.now(timezone.utc),
    )
    db.add_all([bca, qris, card, archived])
    db.commit()
    cash = db.scalar(select(Account).where(Account.user_id == user.id, Account.name == "Cash"))
    return user, {"cash": cash, "bca": bca, "qris": qris, "card": card, "archived": archived}


def _msg(text, msg_id=1, reply_to=None):
    m = {"chat": {"id": CHAT}, "text": text, "message_id": msg_id}
    if reply_to is not None:
        m["reply_to_message"] = {"message_id": reply_to}
    return {"message": m}


def _edit(text, msg_id=1):
    return {"edited_message": {"chat": {"id": CHAT}, "text": text, "message_id": msg_id}}


def _cb(data, msg_id=501):
    return {
        "callback_query": {
            "id": "cb1",
            "data": data,
            "message": {"chat": {"id": CHAT}, "message_id": msg_id},
        }
    }


# --- Parser & Categorizer vocabulary ------------------------------------------

def test_parser_fixes_fee_and_enriches_vocabulary():
    now = datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc)
    # "fee" must not trigger income!
    r1 = parse_quick_input("admin fee transfer 2500", now)
    assert r1.type == "expense" and r1.amount == 2500

    # "beli bunga" (flowers) must be expense, whereas "bunga bank" is income
    assert parse_quick_input("beli bunga 50k", now).type == "expense"
    assert parse_quick_input("bunga bank 12rb", now).type == "income"

    # explicit "+" forces income, rp/idr prefix works, kmrn & weekday work
    r2 = parse_quick_input("+250k dari teman", now)
    assert r2.type == "income" and r2.amount == 250_000
    assert parse_quick_input("rp15k kopi", now).amount == 15_000
    assert parse_quick_input("kmrn makan 20k", now).occurred_at.day == 30
    # 2026-12-01 is Tuesday -> "senin lalu" is 2026-11-30
    assert parse_quick_input("senin lalu kopi 22k", now).occurred_at.day == 30


def test_categorizer_short_tokens_and_daily_brands(db, uid):
    assert suggest_category(db, "es teh manis", "expense", uid).name == "Jajan"
    assert suggest_category(db, "kopi fore", "expense", uid).name == "Jajan"
    assert suggest_category(db, "mie gacoan", "expense", uid).name == "Makan"
    assert suggest_category(db, "maxim ke stasiun", "expense", uid).name == "Transport"
    assert suggest_category(db, "laundry kiloan", "expense", uid).name == "Kos"
    assert suggest_category(db, "cukur rambut", "expense", uid).name == "Kesehatan"


# --- Accounts & Inline Account Switcher ---------------------------------------

def test_account_detection_and_inline_switch(db, setup):
    user, accs = setup
    tg = FakeTG()
    handle_update(_msg("kopi fore 28k qris", msg_id=10), db, tg)
    tx = db.scalars(select(Transaction)).first()
    assert tx.account_id == accs["qris"].id
    assert tx.description == "kopi fore"  # "qris" stripped from description
    assert "QRIS" in tg.sent[0][1]

    # Tap "💳 Akun" -> shows active accounts (no archived) + Back button
    bot_msg_id = tg.sent[0][3]
    handle_update(_cb(f"pa:{tx.id}", msg_id=bot_msg_id), db, tg)
    kb_texts = [b["text"] for row in tg.edits[-1][3]["inline_keyboard"] for b in row]
    assert "BCA" in kb_texts and "Card" in kb_texts and "← Kembali" in kb_texts
    assert "OldBank" not in kb_texts

    # Tap "← Kembali" -> restores confirmation without writing a revision
    handle_update(_cb(f"bk:{tx.id}", msg_id=bot_msg_id), db, tg)
    assert "Tercatat" in tg.edits[-1][2]
    assert db.scalars(select(TransactionRevision)).all() == []

    # Switch account to Card -> records revision & updates message
    handle_update(_cb(f"sa:{tx.id}:{accs['card'].id}", msg_id=bot_msg_id), db, tg)
    db.refresh(tx)
    assert tx.account_id == accs["card"].id
    assert "Card" in tg.edits[-1][2]
    assert len(db.scalars(select(TransactionRevision)).all()) == 1


# --- Transfers ----------------------------------------------------------------

def test_transfer_shortcuts_and_errors(db, setup):
    user, accs = setup
    tg = FakeTG()

    handle_update(_msg("tf bca qris 200k", msg_id=20), db, tg)
    assert account_balance(db, user.id, accs["bca"].id) == 800_000
    assert account_balance(db, user.id, accs["qris"].id) == 400_000
    assert "BCA → QRIS" in tg.sent[-1][1]
    # Transfer keyboard has only Delete (no Category button, closes gap U6)
    kb_texts = [b["text"] for row in tg.sent[-1][2]["inline_keyboard"] for b in row]
    assert kb_texts == ["🗑 Hapus"]

    # Top-up e-wallet phrasing
    handle_update(_msg("topup qris 100k dari bca", msg_id=21), db, tg)
    assert account_balance(db, user.id, accs["bca"].id) == 700_000
    assert account_balance(db, user.id, accs["qris"].id) == 500_000

    # ATM cash withdrawal shortcut
    handle_update(_msg("tarik tunai 300k bca", msg_id=22), db, tg)
    assert account_balance(db, user.id, accs["bca"].id) == 400_000
    assert account_balance(db, user.id, accs["cash"].id) == 300_000

    # Unknown account gives helpful error without creating an expense
    count_before = len(db.scalars(select(Transaction)).all())
    handle_update(_msg("tf bca dana 50k", msg_id=23), db, tg)
    assert len(db.scalars(select(Transaction)).all()) == count_before
    assert 'Akun "dana" belum ada' in tg.sent[-1][1]
    assert "BCA" in tg.sent[-1][1]


# --- Multi-line & In-Place Edit -----------------------------------------------

def test_multiline_and_delete_all(db, setup):
    user, accs = setup
    tg = FakeTG()
    text = "parkir 5k cash\nkopi tomoro 22k qris\nayam geprek 28k card"
    handle_update(_msg(text, msg_id=30), db, tg)
    txs = db.scalars(select(Transaction).order_by(Transaction.id)).all()
    assert len(txs) == 3
    assert [t.amount for t in txs] == [5000, 22000, 28000]
    assert [t.account_id for t in txs] == [accs["cash"].id, accs["qris"].id, accs["card"].id]
    assert "3 transaksi tercatat (Rp55.000)" in tg.sent[-1][1]

    # Delete all via inline button records 3 revisions
    handle_update(_cb("delm:30", msg_id=tg.sent[-1][3]), db, tg)
    assert db.scalars(select(Transaction)).all() == []
    assert len(db.scalars(select(TransactionRevision)).all()) == 3


def test_edited_message_updates_in_place_without_duplicates(db, setup):
    user, accs = setup
    tg = FakeTG()

    # Forgot 'k' -> hint shown
    handle_update(_msg("makan siang 25", msg_id=40), db, tg)
    assert "lupa 'k'?" in tg.sent[0][1]
    bot_msg_id = tg.sent[0][3]

    # Edit chat message -> updates same row, edits bot bubble, zero duplicates!
    handle_update(_edit("makan siang 25k qris", msg_id=40), db, tg)
    txs = db.scalars(select(Transaction)).all()
    assert len(txs) == 1
    assert txs[0].amount == 25_000
    assert txs[0].account_id == accs["qris"].id
    assert len(tg.edits) == 1
    assert tg.edits[0][1] == bot_msg_id
    assert "Diperbarui" in tg.edits[0][2] and "Rp25.000" in tg.edits[0][2]
    assert len(db.scalars(select(TransactionRevision)).all()) == 1

    # Editing an unknown/old message_id must never create a transaction
    handle_update(_edit("kopi 15k", msg_id=999), db, tg)
    assert len(db.scalars(select(Transaction)).all()) == 1


def test_edited_multiline_syncs_rows(db, setup):
    user, accs = setup
    tg = FakeTG()
    handle_update(_msg("parkir 5k cash\nkopi 20k qris", msg_id=45), db, tg)
    assert len(db.scalars(select(Transaction)).all()) == 2

    # Edit to 3 lines (modify second, add third)
    handle_update(_edit("parkir 5k cash\nkopi 25k card\nmakan 30k qris", msg_id=45), db, tg)
    txs = db.scalars(select(Transaction).order_by(Transaction.id)).all()
    assert [t.amount for t in txs] == [5000, 25000, 30000]
    assert "Diperbarui (3 transaksi)" in tg.edits[-1][2]


# --- Receipt OCR: Split Bill, Explicit Rounding & Reply -----------------------

_SPLIT_RECEIPT = {
    "merchant": "Warung Padang",
    "date": "2026-12-01",
    "total": 128400,
    "currency": "IDR",
    "category_hint": "Makan",
    "items": [
        {"name": "Ayam Bakar", "qty": 1, "price": 36000},
        {"name": "Es Teh", "qty": 1, "price": 8000},
        {"name": "Rendang", "qty": 1, "price": 45000},
    ],
    "is_receipt": True,
    "confidence": 0.95,
}


def test_receipt_caption_split_exact_no_auto_rounding(db, setup, monkeypatch):
    user, accs = setup
    monkeypatch.setattr(ocr, "_call_vision", lambda b, m: _SPLIT_RECEIPT)
    monkeypatch.setattr(
        ocr,
        "_call_text_split",
        lambda raw, note: {
            "user_share": 48400,
            "user_items": ["Ayam Bakar", "Es Teh"],
            "split_note": "Ayam Bakar, Es Teh + PB1 10%",
        },
    )

    tg = FakeTG()
    update = {
        "message": {
            "chat": {"id": CHAT},
            "message_id": 60,
            "photo": [{"file_id": "p1"}],
            "caption": "aku ayam bakar + es teh, card",
        }
    }
    handle_update(update, db, tg)
    tx = db.scalars(select(Transaction)).first()
    # Exact share preserved (not rounded to 50k!)
    assert tx.amount == 48400
    assert tx.account_id == accs["card"].id
    assert "Ayam Bakar" in tx.note and "Rp128.400" in tx.note
    # Single clean bubble: "Membaca struk…" was edited in place
    assert len(tg.sent) == 1 and "Membaca struk" in tg.sent[0][1]
    assert len(tg.edits) == 1 and "Rp48.400" in tg.edits[0][2]


def test_receipt_caption_explicit_rounding_and_reply_followup(db, setup, monkeypatch):
    user, accs = setup
    monkeypatch.setattr(ocr, "_call_vision", lambda b, m: _SPLIT_RECEIPT)
    monkeypatch.setattr(
        ocr,
        "_call_text_split",
        lambda raw, note: {
            "user_share": 48400,
            "user_items": ["Ayam Bakar", "Es Teh"],
            "split_note": "Ayam Bakar, Es Teh + PB1 10%",
        },
    )

    tg = FakeTG()
    # 1. Send photo as uncompressed image document without caption -> records full 128.400
    handle_update(
        {
            "message": {
                "chat": {"id": CHAT},
                "message_id": 61,
                "document": {"file_id": "d1", "mime_type": "image/png"},
            }
        },
        db,
        tg,
    )
    tx = db.scalars(select(Transaction)).first()
    assert tx.amount == 128400
    bot_msg_id = tx.bot_message_id

    # 2. Reply to bot's confirmation with split items (no rounding) -> exact 48.400
    handle_update(_msg("aku ayam bakar + es teh", msg_id=62, reply_to=bot_msg_id), db, tg)
    db.refresh(tx)
    assert tx.amount == 48400
    assert "Rp48.400" in tg.edits[-1][2]

    # 3. Reply again with explicit rounding + account -> forces exact 50.000 on QRIS
    handle_update(_msg("buletin 50k qris", msg_id=63, reply_to=bot_msg_id), db, tg)
    db.refresh(tx)
    assert tx.amount == 50000
    assert tx.account_id == accs["qris"].id
    assert "dibulatkan" in tx.note
    assert "Rp50.000" in tg.edits[-1][2] and "QRIS" in tg.edits[-1][2]


def test_receipt_even_split_bagi_2_rounds_down(db, setup, monkeypatch):
    user, accs = setup
    odd_receipt = {**_SPLIT_RECEIPT, "total": 100001}
    monkeypatch.setattr(ocr, "_call_vision", lambda b, m: odd_receipt)

    tg = FakeTG()
    handle_update(
        {
            "message": {
                "chat": {"id": CHAT},
                "message_id": 64,
                "photo": [{"file_id": "p2"}],
                "caption": "bagi 2 qris",
            }
        },
        db,
        tg,
    )
    tx = db.scalars(select(Transaction)).first()
    assert tx.amount == 50000  # division rounds down (D-25)
    assert tx.account_id == accs["qris"].id


# --- Real-Time Budget Alerts, /saldo, /hariini & Morning Digest ---------------

def test_realtime_budget_alert_on_quick_add(db, setup):
    user, accs = setup
    makan = db.scalar(select(Category).where(Category.user_id == user.id, Category.name == "Makan"))
    set_budget(db, makan.id, 100_000, user.id, None)

    tg = FakeTG()
    handle_update(_msg("makan siang 85k qris", msg_id=70), db, tg)
    reply = tg.sent[-1][1]
    assert "Sisa budget Makan" in reply and "Rp15.000" in reply
    assert "85%" in reply  # 80% alert fired immediately!

    # Second purchase crossing 100% triggers 100% alert without repeating 80%
    handle_update(_msg("makan malam 25k qris", msg_id=71), db, tg)
    reply2 = tg.sent[-1][1]
    assert "lewat" in reply2 and "Rp10.000" in reply2
    assert "jebol" in reply2


def test_saldo_and_hariini_list_items(db, setup):
    user, accs = setup
    tg = FakeTG()
    handle_update(_msg("kopi fore 28k qris", msg_id=80), db, tg)
    handle_update(_msg("/saldo", msg_id=81), db, tg)
    saldo_reply = tg.sent[-1][1]
    assert "Saldo saat ini" in saldo_reply
    assert "BCA: Rp1.000.000" in saldo_reply
    assert "QRIS: Rp172.000" in saldo_reply
    assert "OldBank" not in saldo_reply  # archived skipped

    handle_update(_msg("/hariini", msg_id=82), db, tg)
    today_reply = tg.sent[-1][1]
    assert "kopi fore" in today_reply and "(QRIS)" in today_reply


def test_morning_digest_skips_empty_and_reports_recurring(db, setup):
    user, accs = setup
    now = now_local()
    # Yesterday had 0 tx and no recurring -> returns None (no spam!)
    assert build_daily_digest(db, now, user.id) is None

    # Create a due recurring bill today -> digest runs and reports it
    rec = RecurringTx(
        user_id=user.id,
        amount=55_000,
        type="expense",
        account_id=accs["card"].id,
        description="Spotify",
        day_of_month=now.day,
        next_run=now.date(),
        active=True,
    )
    db.add(rec)
    db.commit()

    created = []
    assert run_due_recurring(db, now.date(), created_out=created) == 1
    msg = build_daily_digest(db, now, user.id, recurring_today=created)
    assert msg is not None
    assert "Otomatis tercatat hari ini" in msg
    assert "Spotify" in msg and "Rp55.000" in msg and "Card" in msg
    assert "Aman jajan" not in msg
