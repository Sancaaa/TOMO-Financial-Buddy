"""Logika bot Telegram, terpisah dari transport agar mudah dites.

`handle_update` menerima dict update mentah dari Telegram, Session, dan klien.
Multi-user: pemilik ditentukan dari `chat_id` → `User.telegram_chat_id`.
"""

import secrets
import time
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.bot import format as fmt
from app.core.clock import now_local
from app.core.config import settings
from app.models import Account, Category, Receipt, Transaction, User
from app.services import ocr as ocr_service
from app.services.alerts import check_budget_alerts
from app.services.budget import overview, resolve_period
from app.services.categorizer import learn_from_correction, suggest_category
from app.services.ledger import account_balances
from app.services.money import percent, range_label, rupiah
from app.services.notifications import notify
from app.services.parser import (
    ParsedTransfer,
    TransferError,
    extract_account,
    extract_date,
    extract_explicit_amount,
    has_split_instruction,
    parse_quick_input,
    parse_transfer_input,
)
from app.services.period import period_bounds
from app.services.receipts import build_draft, format_split_note, process_receipt
from app.services.revisions import record_revision
from app.services.summary import period_summary, spending_comparison
from app.services.transactions import default_account

LINK_CODE_TTL = timedelta(minutes=15)
_LINK_MAX_FAILS, _LINK_WINDOW_SECONDS, _LINK_MAX_CHATS = 5, 15 * 60, 10_000
_link_fails: dict[str, list[float]] = {}
_IMAGE_MIMES = {"image/jpeg", "image/png", "image/webp"}


def _link_recent_fails(chat_key: str, now: float) -> list[float]:
    fails = [t for t in _link_fails.get(chat_key, []) if now - t < _LINK_WINDOW_SECONDS]
    if fails:
        _link_fails[chat_key] = fails
    else:
        _link_fails.pop(chat_key, None)
    return fails


def _link_record_fail(chat_key: str, now: float) -> None:
    if chat_key not in _link_fails and len(_link_fails) >= _LINK_MAX_CHATS:
        del _link_fails[next(iter(_link_fails))]
    _link_fails.setdefault(chat_key, []).append(now)


def _resolve_user(db: Session, chat_id) -> User | None:
    if chat_id is None:
        return None
    return db.scalar(select(User).where(User.telegram_chat_id == str(chat_id)))


def _active_accounts(db: Session, user_id: int) -> list[Account]:
    return list(
        db.scalars(select(Account).where(Account.user_id == user_id, Account.archived_at.is_(None)).order_by(Account.id)).all()
    )


def _msg_id(resp: dict | None) -> int | None:
    mid = (resp.get("result") or {}).get("message_id") if isinstance(resp, dict) else None
    return mid if isinstance(mid, int) else None


def _is_image_doc(msg: dict) -> bool:
    doc = msg.get("document")
    return isinstance(doc, dict) and (doc.get("mime_type") or "").lower() in _IMAGE_MIMES


def _send_or_edit(tg, chat_id, bot_msg_id: int | None, text: str, reply_markup=None) -> int | None:
    if bot_msg_id is not None:
        tg.edit_message_text(chat_id, bot_msg_id, text, reply_markup=reply_markup)
        return bot_msg_id
    return _msg_id(tg.send_message(chat_id, text, reply_markup=reply_markup))


def handle_update(update: dict, db: Session, tg) -> None:
    if "callback_query" in update:
        cq = update["callback_query"]
        user = _resolve_user(db, (cq.get("message") or {}).get("chat", {}).get("id"))
        if user is None:
            tg.answer_callback_query(cq["id"], "Tidak diizinkan")
            return
        _handle_callback(cq, db, tg, user)
        return

    if "edited_message" in update:
        msg = update["edited_message"]
        if msg and (user := _resolve_user(db, msg["chat"]["id"])):
            _handle_edited_message(msg, msg["chat"]["id"], db, tg, user)
        return

    msg = update.get("message")
    if not msg:
        return
    chat_id = msg["chat"]["id"]
    text = (msg.get("text") or "").strip()

    if text.lower().startswith(("/link", "/start ")):
        _handle_link(text, chat_id, db, tg)
        return

    user = _resolve_user(db, chat_id)
    if user is None:
        tg.send_message(
            chat_id,
            f"Kamu belum terhubung ke akun TOMO.\nchat_id kamu: <code>{chat_id}</code>\n"
            "Buka aplikasi web → <b>Pengaturan → Tautkan Telegram</b>, lalu kirim <code>/link KODE</code> ke sini.",
        )
        return

    if "photo" in msg or _is_image_doc(msg):
        _handle_photo(msg, chat_id, db, tg, user)
    elif "document" in msg:
        tg.send_message(chat_id, "Kirim struk sebagai <b>foto</b> atau gambar (JPG/PNG/WebP) ya, biar bisa dibaca OCR.")
    elif not text:
        return
    elif text.startswith("/"):
        _handle_command(text, chat_id, db, tg, user)
    else:
        reply_mid = (msg.get("reply_to_message") or {}).get("message_id")
        if isinstance(reply_mid, int) and _try_receipt_reply(text, reply_mid, chat_id, db, tg, user):
            return
        _handle_text_entry(text, msg.get("message_id"), chat_id, db, tg, user)


def _handle_link(text: str, chat_id, db: Session, tg) -> None:
    parts = text.split()
    if len(parts) < 2:
        tg.send_message(chat_id, "Format: <code>/link KODE</code> (ambil kode di web).")
        return
    chat_key, mono = str(chat_id), time.monotonic()
    if len(_link_recent_fails(chat_key, mono)) >= _LINK_MAX_FAILS:
        tg.send_message(chat_id, "Terlalu banyak percobaan. Coba lagi 15 menit lagi ya.")
        return
    code = "".join(parts[1:]).replace("-", "").upper()
    now = now_local()
    for user in db.scalars(select(User)).all():
        stored = (user.settings or {}).get("link_code")
        if not stored or not secrets.compare_digest(stored.encode(), code.encode()):
            continue
        expires = (user.settings or {}).get("link_expires")
        if expires and datetime.fromisoformat(expires) < now:
            _link_record_fail(chat_key, mono)
            tg.send_message(chat_id, "Kode sudah kedaluwarsa. Buat kode baru di web.")
            return
        prev = _resolve_user(db, chat_id)
        if prev is not None and prev.id != user.id:
            prev.telegram_chat_id = None
        user.telegram_chat_id = chat_key
        s = dict(user.settings or {})
        s.pop("link_code", None)
        s.pop("link_expires", None)
        user.settings = s
        notify(db, user.id, "telegram", "Telegram tertaut ke akunmu.", "/pengaturan")
        db.commit()
        _link_fails.pop(chat_key, None)
        tg.send_message(chat_id, f"✅ Terhubung sebagai <b>{fmt.esc(user.username)}</b>. Sekarang kamu bisa catat transaksi lewat chat ini.")
        return
    _link_record_fail(chat_key, mono)
    tg.send_message(chat_id, "Kode tidak valid. Cek lagi di web ya.")


# --- Unified parsing, persistence & rendering for single and multi-line -------

def _parse_lines(text: str, db: Session, user: User, now: datetime) -> tuple[list[dict], str | None]:
    """Parse one or more lines into transaction field dicts (plus first error if none parsed)."""
    accounts = _active_accounts(db, user.id)
    fallback = default_account(db, user)
    rows: list[dict] = []
    first_err: str | None = None

    for line in (ln.strip() for ln in text.splitlines() if ln.strip()):
        tf = parse_transfer_input(line, accounts, now)
        if isinstance(tf, TransferError):
            first_err = first_err or tf.message
            continue
        if isinstance(tf, ParsedTransfer):
            tf_amt = tf.amount - tf.fee if tf.fee_deducted else tf.amount
            rows.append({
                "amount": tf_amt, "type": "transfer", "category_id": None,
                "account_id": tf.account_id, "dest_account_id": tf.dest_account_id,
                "description": tf.description or None, "occurred_at": tf.occurred_at, "raw_input": line,
            })
            if tf.fee > 0:
                by_id = {a.id: a.name for a in accounts}
                fee_desc = f"Biaya transfer {by_id.get(tf.account_id, '?')} → {by_id.get(tf.dest_account_id, '?')}"
                fee_cat = suggest_category(db, fee_desc, "expense", user.id)
                rows.append({
                    "amount": tf.fee, "type": "expense", "category_id": fee_cat.id if fee_cat else None,
                    "account_id": tf.account_id, "dest_account_id": None,
                    "description": fee_desc, "occurred_at": tf.occurred_at, "raw_input": line,
                })
            continue
        acc, stripped = extract_account(line, accounts)
        parsed = parse_quick_input(stripped, now)
        if parsed is None and acc is not None:
            parsed, acc = parse_quick_input(line, now), None
        if parsed is None:
            continue
        cat = suggest_category(db, parsed.description, parsed.type, user.id)
        rows.append({
            "amount": parsed.amount, "type": parsed.type, "category_id": cat.id if cat else None,
            "account_id": (acc or fallback).id if (acc or fallback) else None, "dest_account_id": None,
            "description": parsed.description or None, "occurred_at": parsed.occurred_at, "raw_input": line,
        })
    return rows, first_err


def _render_txs(
    db: Session, user_id: int, txs: list[Transaction], now: datetime,
    *, source_msg_id: int | None = None, edited: bool = False, alerts: list[str] | None = None,
) -> tuple[str, dict | None]:
    if len(txs) == 1:
        tx = txs[0]
        if edited:
            hdr = "✏️ Diperbarui (dari struk)" if tx.receipt_id else ("✏️ Transfer diperbarui" if tx.type == "transfer" else "✏️ Diperbarui")
        else:
            hdr = "✅ Tercatat (dari struk)" if tx.receipt_id else ("✅ Transfer tercatat" if tx.type == "transfer" else "✅ Tercatat")
        bline = fmt.category_budget_line(overview(db, user_id), tx.category_id) if tx.type == "expense" else None
        return fmt.tx_confirmation(tx, now, header=hdr, budget_line=bline, alerts=alerts), fmt.confirm_keyboard(tx.id, is_transfer=(tx.type == "transfer"))

    blines: list[str] = []
    cids = list(dict.fromkeys(t.category_id for t in txs if t.type == "expense"))
    if cids:
        ov = overview(db, user_id)
        for cid in cids:
            if any(c.category_id == cid and c.budget > 0 for c in ov.categories):
                if line := fmt.category_budget_line(ov, cid):
                    blines.append(line)
        if not blines and ov.total_budget is not None:
            if line := fmt.category_budget_line(ov, None):
                blines.append(line)
    return fmt.multi_confirmation(txs, edited=edited, budget_lines=blines, alerts=alerts), (
        fmt.multi_keyboard(source_msg_id) if source_msg_id is not None else None
    )


def _handle_text_entry(text: str, src_mid: int | None, chat_id, db: Session, tg, user: User) -> None:
    now = now_local()
    rows, err = _parse_lines(text, db, user, now)
    if not rows:
        tg.send_message(
            chat_id,
            err or "Nominal tidak terbaca 🤔 Coba: <code>makan 15k qris</code> / <code>+50k dari nyokap</code> / <code>tf bca qris 200k</code>",
        )
        return

    txs = [Transaction(user_id=user.id, source="telegram", telegram_message_id=src_mid, **r) for r in rows]
    db.add_all(txs)
    db.commit()
    for t in txs:
        db.refresh(t)

    alerts = check_budget_alerts(db, user.id) if any(t.type == "expense" for t in txs) else []
    body, kb = _render_txs(db, user.id, txs, now, source_msg_id=src_mid, alerts=alerts)
    bot_mid = _msg_id(tg.send_message(chat_id, body, reply_markup=kb))
    if bot_mid is not None:
        for t in txs:
            t.bot_message_id = bot_mid
        db.commit()


def _handle_edited_message(msg: dict, chat_id, db: Session, tg, user: User) -> None:
    mid = msg.get("message_id")
    if not isinstance(mid, int):
        return
    existing = list(
        db.scalars(
            select(Transaction)
            .where(Transaction.user_id == user.id, Transaction.telegram_message_id == mid)
            .order_by(Transaction.id)
        ).all()
    )
    if not existing:
        return  # never duplicate old/deleted messages

    if "photo" in msg or _is_image_doc(msg):
        if (cap := (msg.get("caption") or "").strip()) and len(existing) == 1 and existing[0].receipt_id:
            _apply_receipt_note(existing[0], cap, chat_id, db, tg, user, record_rev=True, edited=True)
        return

    text = (msg.get("text") or "").strip()
    if not text or text.startswith("/"):
        return
    now = now_local()
    rows, err = _parse_lines(text, db, user, now)
    if not rows:
        if err:
            tg.send_message(chat_id, err)
        return

    bot_mid = existing[0].bot_message_id
    kept: list[Transaction] = []
    for i, r in enumerate(rows):
        if i < len(existing):
            tx = existing[i]
            record_revision(db, tx, "update", "telegram")
            for k, v in r.items():
                setattr(tx, k, v)
            kept.append(tx)
        else:
            tx = Transaction(user_id=user.id, source="telegram", telegram_message_id=mid, bot_message_id=bot_mid, **r)
            db.add(tx)
            kept.append(tx)
    for extra in existing[len(rows) :]:
        record_revision(db, extra, "delete", "telegram")
        db.delete(extra)
    db.commit()
    for t in kept:
        db.refresh(t)

    alerts = check_budget_alerts(db, user.id) if any(t.type == "expense" for t in kept) else []
    body, kb = _render_txs(db, user.id, kept, now, source_msg_id=mid, edited=True, alerts=alerts)
    new_mid = _send_or_edit(tg, chat_id, bot_mid, body, reply_markup=kb)
    if bot_mid is None and new_mid is not None:
        for t in kept:
            t.bot_message_id = new_mid
        db.commit()


# --- Receipt OCR + unified caption/reply handler ------------------------------

def _handle_photo(msg: dict, chat_id, db: Session, tg, user: User) -> None:
    status_mid = _msg_id(tg.send_message(chat_id, "📸 Membaca struk…"))
    file_id = msg["photo"][-1]["file_id"] if "photo" in msg else msg["document"]["file_id"]
    media_type = "image/jpeg" if "photo" in msg else (msg["document"].get("mime_type") or "image/jpeg").lower()
    try:
        image_bytes = tg.download_file(tg.get_file(file_id))
    except Exception:
        _send_or_edit(tg, chat_id, status_mid, "Gagal mengambil foto dari Telegram. Coba lagi ya.")
        return
    if len(image_bytes) > settings.ocr_max_image_mb * 1024 * 1024:
        _send_or_edit(tg, chat_id, status_mid, f"Ukuran gambar melebihi {settings.ocr_max_image_mb} MB. Kirim versi lebih kecil ya.")
        return

    receipt, extraction = process_receipt(db, image_bytes, user.id, media_type)
    if extraction is None:
        _send_or_edit(tg, chat_id, status_mid, "📸 Struk belum terbaca jelas. Coba foto lebih terang & rata, atau catat manual: <code>indomaret 32rb</code>")
        return

    draft = build_draft(db, extraction, user.id)
    account = default_account(db, user)
    tx = Transaction(
        user_id=user.id, amount=draft.amount, type=draft.type, category_id=draft.category_id,
        account_id=account.id if account else None, description=draft.description, note=draft.note,
        occurred_at=draft.occurred_at, source="ocr", receipt_id=receipt.id,
        telegram_message_id=msg.get("message_id"), bot_message_id=status_mid,
    )
    db.add(tx)
    db.commit()
    db.refresh(tx)

    caption = (msg.get("caption") or "").strip()
    if caption:
        _apply_receipt_note(tx, caption, chat_id, db, tg, user, record_rev=False, edited=False)
        return

    alerts = check_budget_alerts(db, user.id)
    body, kb = _render_txs(db, user.id, [tx], now_local(), alerts=alerts)
    final_mid = _send_or_edit(tg, chat_id, status_mid, body, reply_markup=kb)
    if final_mid is not None and tx.bot_message_id != final_mid:
        tx.bot_message_id = final_mid
        db.commit()


def _try_receipt_reply(text: str, reply_mid: int, chat_id, db: Session, tg, user: User) -> bool:
    tx = db.scalar(
        select(Transaction).where(
            Transaction.user_id == user.id, Transaction.bot_message_id == reply_mid, Transaction.receipt_id.is_not(None)
        )
    )
    if tx is None:
        return False
    _apply_receipt_note(tx, text, chat_id, db, tg, user, record_rev=True, edited=True)
    return True


def _apply_receipt_note(
    tx: Transaction, text: str, chat_id, db: Session, tg, user: User, *, record_rev: bool, edited: bool
) -> None:
    """Apply caption or follow-up reply (account, date, split bill, explicit rounding) to a receipt tx."""
    now = now_local()
    receipt = db.get(Receipt, tx.receipt_id) if tx.receipt_id else None
    explicit_amount, rest = extract_explicit_amount(text)
    acc, rest = extract_account(rest, _active_accounts(db, user.id))
    dt, after_date = extract_date(rest, now)
    explicit_date = dt if after_date != rest else None
    split_instr = after_date.strip() if has_split_instruction(after_date) else None

    new_amount, new_note, new_cat_id = tx.amount, tx.note, tx.category_id
    r_total = receipt.total if receipt else None

    if explicit_amount is not None:
        detail = split_instr or (tx.note if tx.note and not tx.note.startswith("Item:") else None)
        new_amount = explicit_amount
        new_note = format_split_note(r_total, detail, rounded=True)
    elif split_instr and receipt and receipt.ocr_raw is not None:
        try:
            share, items, split_note = ocr_service.resolve_split_from_raw(receipt.ocr_raw, r_total, split_instr)
        except Exception:
            tg.send_message(chat_id, "Gagal menghitung bagian struk. Tulis nominal langsung, mis. <code>buletin 55k</code>.")
            return
        if share is None:
            tg.send_message(chat_id, "Item belum cocok di struk. Sebut nama item lain atau tulis <code>buletin 55k</code>.")
            return
        new_amount = share
        new_note = format_split_note(r_total, split_note or ", ".join(items) or split_instr, rounded=False)
        if items and (cat := suggest_category(db, " ".join([receipt.merchant or "", *items]), "expense", user.id)):
            new_cat_id = cat.id

    if record_rev:
        record_revision(db, tx, "update", "telegram")
    tx.amount, tx.note, tx.category_id, tx.raw_input = new_amount, new_note, new_cat_id, text
    if acc is not None:
        tx.account_id = acc.id
    if explicit_date is not None:
        tx.occurred_at = explicit_date
    db.commit()
    db.refresh(tx)

    alerts = check_budget_alerts(db, user.id)
    body, kb = _render_txs(db, user.id, [tx], now, edited=edited, alerts=alerts)
    final_mid = _send_or_edit(tg, chat_id, tx.bot_message_id, body, reply_markup=kb)
    if final_mid is not None and tx.bot_message_id != final_mid:
        tx.bot_message_id = final_mid
        db.commit()


# --- Commands & callbacks -----------------------------------------------------

def _handle_command(text: str, chat_id, db: Session, tg, user: User) -> None:
    parts = text.split(maxsplit=1)
    cmd = parts[0].lstrip("/").split("@")[0].lower()
    arg = parts[1].strip() if len(parts) > 1 else ""
    now = now_local()

    if cmd in ("start", "help"):
        tg.send_message(chat_id, fmt.HELP_TEXT)
    elif cmd == "hariini":
        start, end = _day_bounds(now)
        txs = list(db.scalars(
            select(Transaction).where(Transaction.user_id == user.id, Transaction.occurred_at >= start, Transaction.occurred_at <= end)
            .order_by(Transaction.occurred_at.desc(), Transaction.id.desc()).limit(16)
        ).all())
        tg.send_message(chat_id, fmt.today_summary_text(now, period_summary(db, start, end, user.id), txs))
    elif cmd == "minggu":
        today_start, end = _day_bounds(now)
        start = today_start - timedelta(days=6)
        cur = period_summary(db, start, end, user.id)
        prev = period_summary(db, start - timedelta(days=7), start - timedelta(microseconds=1), user.id)
        body = fmt.summary_text("7 hari terakhir", cur)
        if prev.total_expense > 0:
            pct = percent(cur.total_expense - prev.total_expense, prev.total_expense)
            arah, em = ("lebih boros", "📈") if cur.total_expense >= prev.total_expense else ("lebih hemat", "📉")
            body += f"\n\n{em} {abs(pct)}% {arah} dari 7 hari sebelumnya."
        tg.send_message(chat_id, body)
    elif cmd == "bulan":
        period, day = resolve_period(db, user.id, None)
        start, end = period_bounds(period, day)
        title = "Bulan ini" if day == 1 else f"Periode ini ({range_label(start.date(), end.date())})"
        body = fmt.summary_text(title, period_summary(db, start, end, user.id))
        if line := fmt.comparison_line(spending_comparison(db, period, day, user.id)):
            body += "\n\n" + line
        ov = overview(db, user.id, period)
        if ov.total_budget is not None:
            icon = "🔴" if ov.total_spent > ov.total_budget else "📊"
            body += f"\n{icon} Budget total {fmt.remaining_phrase(ov.total_spent, ov.total_budget)} ({ov.days_left} hari lagi)"
        tg.send_message(chat_id, body)
    elif cmd == "budget":
        body = fmt.budget_text(overview(db, user.id))
        if arg:
            body = "Pengaturan budget sekarang dilakukan di web → menu <b>Rencana</b> ya.\n\n" + body
        tg.send_message(chat_id, body)
    elif cmd == "saldo":
        bals = account_balances(db, user.id)
        tg.send_message(chat_id, fmt.saldo_text([(a.name, bals.get(a.id, 0)) for a in _active_accounts(db, user.id)]))
    elif cmd == "siklus":
        tg.send_message(chat_id, "Pengaturan siklus budget sekarang dilakukan di web → menu <b>Rencana</b> ya.")
    elif cmd == "undo":
        tx = db.scalars(
            select(Transaction).where(Transaction.user_id == user.id).order_by(Transaction.created_at.desc(), Transaction.id.desc())
        ).first()
        if tx is None:
            tg.send_message(chat_id, "Belum ada transaksi untuk dihapus.")
            return
        if tx.type == "transfer":
            label = f"Transfer {rupiah(tx.amount)} ({fmt.esc(tx.account.name if tx.account else '?')} → {fmt.esc(tx.dest_account.name if tx.dest_account else '?')})"
        else:
            acc = f" ({fmt.esc(tx.account.name)})" if tx.account else ""
            desc = f" — {fmt.esc(tx.description)}" if tx.description else ""
            label = f"{rupiah(tx.amount)}{desc}{acc}"
        record_revision(db, tx, "delete", "telegram")
        db.delete(tx)
        db.commit()
        tg.send_message(chat_id, f"↩️ Dihapus: {label}")
    else:
        tg.send_message(chat_id, "Perintah tidak dikenal. Ketik /help ya.")


def _handle_callback(cq: dict, db: Session, tg, user: User) -> None:
    cq_id = cq["id"]
    msg = cq.get("message") or {}
    chat_id, message_id = msg.get("chat", {}).get("id"), msg.get("message_id")
    action, _, rest = (cq.get("data") or "").partition(":")

    def _owned_tx(raw_id: str) -> Transaction | None:
        tid = _to_int(raw_id)
        tx = db.get(Transaction, tid) if tid is not None else None
        return tx if tx is not None and tx.user_id == user.id else None

    if action in ("pc", "pa"):
        tx = _owned_tx(rest)
        if tx is None or tx.type == "transfer" or tx.source == "adjustment":
            tg.answer_callback_query(cq_id, "Transaksi tidak bisa diubah")
            return
        label = rupiah(tx.amount) + (f" — {fmt.esc(tx.description)}" if tx.description else "")
        if action == "pc":
            ttype = tx.type if tx.type in ("expense", "income") else "expense"
            items = db.scalars(select(Category).where(Category.user_id == user.id, Category.type == ttype).order_by(Category.name)).all()
            prompt, kb = f"Pilih kategori untuk <b>{label}</b>:", fmt.picker_keyboard(tx.id, "sc", items, 3)
        else:
            prompt, kb = f"Pilih akun untuk <b>{label}</b>:", fmt.picker_keyboard(tx.id, "sa", _active_accounts(db, user.id), 2)
        tg.edit_message_text(chat_id, message_id, prompt, reply_markup=kb)
        tg.answer_callback_query(cq_id)

    elif action in ("sc", "sa"):
        tx_part, _, target_part = rest.partition(":")
        tx, tid = _owned_tx(tx_part), _to_int(target_part)
        if tx is None or tid is None or tx.type == "transfer" or tx.source == "adjustment":
            tg.answer_callback_query(cq_id, "Data tidak ada")
            return
        if action == "sc":
            cat = db.get(Category, tid)
            if cat is None or cat.user_id != user.id:
                tg.answer_callback_query(cq_id, "Data tidak ada")
                return
            if tx.category_id != cat.id:
                record_revision(db, tx, "update", "telegram")
                tx.category_id = cat.id
            db.commit()
            if tx.description:
                learn_from_correction(db, tx.description, cat)
            notice = "Kategori diperbarui"
        else:
            acc = db.get(Account, tid)
            if acc is None or acc.user_id != user.id or acc.archived_at is not None:
                tg.answer_callback_query(cq_id, "Akun tidak ada")
                return
            if tx.account_id != acc.id:
                record_revision(db, tx, "update", "telegram")
                tx.account_id = acc.id
            db.commit()
            notice = f"Akun: {acc.name}"
        db.refresh(tx)
        alerts = check_budget_alerts(db, user.id) if (action == "sc" and tx.type == "expense") else []
        body, kb = _render_txs(db, user.id, [tx], now_local(), alerts=alerts)
        tg.edit_message_text(chat_id, message_id, body, reply_markup=kb)
        tg.answer_callback_query(cq_id, notice)

    elif action == "bk":
        tx = _owned_tx(rest)
        if tx is None:
            tg.answer_callback_query(cq_id, "Transaksi tidak ada")
            return
        body, kb = _render_txs(db, user.id, [tx], now_local())
        tg.edit_message_text(chat_id, message_id, body, reply_markup=kb)
        tg.answer_callback_query(cq_id)

    elif action in ("del", "delm"):
        if action == "del":
            tx = _owned_tx(rest)
            targets = [tx] if tx is not None else []
        else:
            src_id = _to_int(rest)
            targets = list(db.scalars(select(Transaction).where(Transaction.user_id == user.id, Transaction.telegram_message_id == src_id)).all()) if src_id is not None else []
        if not targets:
            tg.answer_callback_query(cq_id, "Sudah dihapus")
            return
        for tx in targets:
            record_revision(db, tx, "delete", "telegram")
            db.delete(tx)
        db.commit()
        label = "🗑 Transaksi dihapus" if len(targets) == 1 else f"🗑 {len(targets)} transaksi dihapus"
        tg.edit_message_text(chat_id, message_id, label)
        tg.answer_callback_query(cq_id, "Dihapus")

    else:
        tg.answer_callback_query(cq_id)


def _day_bounds(now: datetime) -> tuple[datetime, datetime]:
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    return start, start + timedelta(days=1) - timedelta(microseconds=1)


def _to_int(s: str) -> int | None:
    try:
        return int(s)
    except (ValueError, TypeError):
        return None
