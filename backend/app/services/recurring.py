"""Recurring transactions (rent, subscriptions, installments): the schedule and the daily run.

The schedule lives in ONE place, `_walk`: `occurrences` (the 30-day calendar, the forecast,
the safe-to-spend reserve) and `run_due_recurring` all read it, so two screens cannot
disagree about when a bill falls.

Frequencies (0007): weekly (a weekday), monthly (day 1..28), yearly (a month and a day
1..28). An item may end: `ends_after` payments in total, or no payment after `end_date`.
"""

from calendar import monthrange
from collections.abc import Iterator
from datetime import date, datetime, time, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import LOCAL_TZ
from app.models import RecurringTx, Transaction
from app.services.money import rupiah
from app.services.notifications import notify

# Safety net for the schedule walk; a weekly item over the longest window (180 days) needs 26.
_MAX_STEPS = 5000


def next_month_dom(d: date, dom: int) -> date:
    year, mon = d.year, d.month + 1
    if mon > 12:
        mon = 1
        year += 1
    last = monthrange(year, mon)[1]
    return date(year, mon, min(dom, last))


def first_run(dom: int, today: date) -> date:
    """Tanggal jalan pertama untuk day_of_month: bulan ini bila belum lewat, else bulan depan."""
    last = monthrange(today.year, today.month)[1]
    d = date(today.year, today.month, min(dom, last))
    return d if d >= today else next_month_dom(d, dom)


def first_run_for(
    frequency: str,
    today: date,
    dom: int,
    weekday: int | None,
    month: int | None,
    interval_days: int | None = None,
    start_date: date | None = None,
) -> date:
    """First date on or after `today` that fits the schedule."""
    if frequency == "interval":
        step = max(1, interval_days or 28)
        d = start_date or today
        if d < today:
            # Advance in exact `step`-day hops from anchor date so 1 Dec + 28d -> 29 Dec.
            missed = (today - d).days
            hops = (missed + step - 1) // step
            d = d + timedelta(days=hops * step)
        return d
    if frequency == "weekly":
        return today + timedelta(days=((weekday or 0) - today.weekday()) % 7)
    if frequency == "yearly":
        m = month or 1
        d = date(today.year, m, min(dom, monthrange(today.year, m)[1]))
        if d >= today:
            return d
        y = today.year + 1
        return date(y, m, min(dom, monthrange(y, m)[1]))
    return first_run(dom, today)


def next_after(item: RecurringTx, d: date) -> date:
    """The date of the payment after the one on `d`, by frequency only.

    It does not look at the end of an installment: `occurrences` and `run_due_recurring`
    stop the walk, so this stays a pure date step.
    """
    if item.frequency == "interval":
        return d + timedelta(days=max(1, item.interval_days or 28))
    if item.frequency == "weekly":
        return d + timedelta(days=7)
    if item.frequency == "yearly":
        y = d.year + 1
        return date(y, d.month, min(item.day_of_month, monthrange(y, d.month)[1]))
    return next_month_dom(d, item.day_of_month)


def _ended(item: RecurringTx, number: int, d: date) -> bool:
    """True when payment no. `number` (1-based) on `d` is past the end of the installment."""
    if item.ends_after is not None and number > item.ends_after:
        return True
    return item.end_date is not None and d > item.end_date


def _walk(item: RecurringTx, start: date, end: date) -> Iterator[tuple[int, date]]:
    """(payment number, date) for every payment in [start, end], from `next_run` on.

    The payment number counts from 1 over the whole life of the item (`runs_done` are
    behind us), which is what "ke-3 dari 12" needs. Ignores `active`.
    """
    d, number = item.next_run, item.runs_done + 1
    for _ in range(_MAX_STEPS):
        if d > end or _ended(item, number, d):
            return
        if d >= start:
            yield number, d
        d, number = next_after(item, d), number + 1


def occurrences(item: RecurringTx, start: date, end: date) -> list[date]:
    """Dates the item runs in [start, end]. An inactive item runs on none."""
    if not item.active:
        return []
    return [d for _, d in _walk(item, start, end)]


def numbered_occurrences(item: RecurringTx, start: date, end: date) -> list[tuple[int, date]]:
    """Like `occurrences`, with each payment's number (for "ke-3 dari 12")."""
    return list(_walk(item, start, end)) if item.active else []


def payments_total(item: RecurringTx) -> int | None:
    """Total number of payments of an installment; None when the item never ends."""
    if item.ends_after is not None:
        return item.ends_after
    if item.end_date is not None:
        # counted by the server from the schedule: the ones done plus the ones still ahead
        return item.runs_done + sum(1 for _ in _walk(item, item.next_run, item.end_date))
    return None


def run_due_recurring(
    db: Session,
    today: date,
    created_out: list[Transaction] | None = None,
) -> int:
    """Buat transaksi untuk tiap recurring yang next_run <= today. Kembalikan jumlah dibuat.

    An installment turns itself off after its last payment. If `created_out` is passed,
    every newly created Transaction is appended so the morning digest can report them.
    """
    due = db.scalars(
        select(RecurringTx).where(
            RecurringTx.active.is_(True), RecurringTx.next_run <= today
        )
    ).all()
    created = 0
    for r in due:
        guard = 0
        while r.active and r.next_run <= today and guard < 12:
            occurred = datetime.combine(r.next_run, time(12, 0), tzinfo=LOCAL_TZ)
            tx = Transaction(
                user_id=r.user_id,
                amount=r.amount,
                type=r.type,
                category_id=r.category_id,
                account_id=r.account_id,
                description=r.description,
                occurred_at=occurred,
                source="recurring",
            )
            db.add(tx)
            db.flush()
            if created_out is not None:
                created_out.append(tx)
            r.last_run = r.next_run
            r.runs_done += 1
            r.next_run = next_after(r, r.next_run)
            label = r.description or "Tagihan rutin"
            if _ended(r, r.runs_done + 1, r.next_run):
                r.active = False
                notify(db, r.user_id, "recurring", f"Cicilan {label} selesai ({rupiah(r.amount)}).", "/rencana/tagihan")
            else:
                notify(db, r.user_id, "recurring", f"Tagihan rutin tercatat: {label} ({rupiah(r.amount)}).", "/riwayat")
            created += 1
            guard += 1
    db.commit()
    return created
