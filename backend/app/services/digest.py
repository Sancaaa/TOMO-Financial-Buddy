"""Teks digest harian, rekap mingguan & review akhir periode untuk Telegram."""

import html
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Transaction
from app.services.budget import overview
from app.services.insights import build_insights
from app.services.money import month_label, percent, rupiah
from app.services.summary import period_summary


def _esc(text: str | None) -> str:
    return html.escape(text or "")


def build_daily_digest(
    db: Session,
    now: datetime,
    user_id: int,
    recurring_today: list[Transaction] | None = None,
) -> str | None:
    """Rekap kemarin + posisi budget periode + tagihan rutin hari ini.

    Kembalikan None bila kemarin Rp0 transaksi dan tidak ada tagihan rutin hari ini,
    supaya pagi tanpa aktivitas tidak menyampah chat.
    """
    ref = now - timedelta(days=1)
    day_start = ref.replace(hour=0, minute=0, second=0, microsecond=0)
    day_end = day_start + timedelta(days=1) - timedelta(microseconds=1)
    yesterday = period_summary(db, day_start, day_end, user_id)
    rec = recurring_today or []

    if yesterday.count == 0 and not rec:
        return None

    ov = overview(db, user_id)
    lines = ["🍅 <b>Kabar pagi Tomo</b>"]
    if yesterday.count > 0:
        lines.append(
            f"Kemarin keluar: <b>{rupiah(yesterday.total_expense)}</b> ({yesterday.count} transaksi)"
        )
        top_txs = db.scalars(
            select(Transaction)
            .where(
                Transaction.user_id == user_id,
                Transaction.type == "expense",
                Transaction.occurred_at >= day_start,
                Transaction.occurred_at <= day_end,
            )
            .order_by(Transaction.amount.desc(), Transaction.id.desc())
            .limit(3)
        ).all()
        if top_txs:
            top_parts = [
                f"{_esc(t.description or (t.category.name if t.category else 'Lainnya'))} {rupiah(t.amount)}"
                for t in top_txs
            ]
            lines.append("Terbesar: " + " · ".join(top_parts))
    else:
        lines.append("Kemarin belum ada pengeluaran.")

    lines.append("")
    if ov.total_budget is not None:
        pct = percent(ov.total_spent, ov.total_budget)
        if ov.total_spent > ov.total_budget:
            sisa = f"lewat {rupiah(ov.total_spent - ov.total_budget)}"
        else:
            sisa = f"sisa {rupiah(ov.total_budget - ov.total_spent)}"
        lines.append(
            f"Periode ini: {rupiah(ov.total_spent)} / {rupiah(ov.total_budget)} "
            f"({pct}% · {sisa} · {ov.days_left} hari lagi)"
        )
    else:
        lines.append(f"Periode ini: {rupiah(ov.total_spent)} ({ov.days_left} hari lagi)")

    if rec:
        lines.append("")
        lines.append("🔁 <b>Otomatis tercatat hari ini:</b>")
        for t in rec:
            label = _esc(t.description or "Tagihan rutin")
            acc = f" ({_esc(t.account.name)})" if t.account else ""
            lines.append(f"• {label} — {rupiah(t.amount)}{acc}")

    return "\n".join(lines)


def build_weekly_insight(db: Session, now: datetime, user_id: int) -> str:
    """Rekap 7 hari terakhir vs 7 hari sebelumnya + kategori teratas (FR-4.8)."""
    day_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    week_end = day_start - timedelta(microseconds=1)
    week_start = day_start - timedelta(days=7)
    prev_end = week_start - timedelta(microseconds=1)
    prev_start = week_start - timedelta(days=7)
    cur = period_summary(db, week_start, week_end, user_id)
    prev = period_summary(db, prev_start, prev_end, user_id)

    lines = ["🍅 <b>Rekap mingguan Tomo</b>"]
    lines.append(f"7 hari terakhir: <b>{rupiah(cur.total_expense)}</b>")
    if prev.total_expense > 0:
        pct = percent(cur.total_expense - prev.total_expense, prev.total_expense)
        arah = "lebih boros" if cur.total_expense >= prev.total_expense else "lebih hemat"
        lines.append(f"{abs(pct)}% {arah} dari minggu sebelumnya")
    if cur.per_category:
        lines.append("")
        for ct in cur.per_category[:3]:
            lines.append(f"• {_esc(ct.name)}: {rupiah(ct.total)}")
    # Append shared insight sentences so the bot and the web never disagree (pages.md 5.6).
    ins = build_insights(db, user_id, limit=3)["items"]
    if ins:
        lines.append("")
        lines.append("<b>Sorotan periode ini</b>")
        for it in ins:
            lines.append(f"• {_esc(it['text'])}")
    return "\n".join(lines)


def build_period_review(db: Session, period: str, user_id: int) -> str:
    ov = overview(db, user_id, period)
    lines = [f"📅 <b>Review {month_label(period)}</b>"]
    lines.append(f"Total pengeluaran: <b>{rupiah(ov.total_spent)}</b>")
    if ov.total_budget is not None:
        mark = "✅" if ov.total_spent <= ov.total_budget else "🔴"
        lines.append(f"{mark} Total budget {rupiah(ov.total_budget)}")
    budgeted = [c for c in ov.categories if c.budget > 0]
    if budgeted:
        lines.append("")
        for c in budgeted:
            mark = "✅" if c.spent <= c.budget else "🔴"
            lines.append(f"{mark} {_esc(c.name)}: {rupiah(c.spent)} / {rupiah(c.budget)}")
    return "\n".join(lines)
