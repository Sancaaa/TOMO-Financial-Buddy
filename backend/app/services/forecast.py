"""Forecast and emergency fund (M18, pages.md 6.5 and 6.6).

A forecast shows what the HABITS say, not what the plan hopes: it ignores budgets on
purpose. Per day from tomorrow: recurring income and expenses on their dates (read
through `recurring.occurrences`, the same schedule as the bill calendar), and the
flexible daily spend every day. Amounts are whole rupiah; every division rounds down.

"Fixed" spending is the rows with `source == "recurring"`; everything else is flexible
(owner, 2026-11-30, D7).
"""

from collections import defaultdict
from datetime import date, datetime, time, timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.clock import LOCAL_TZ, now_local
from app.models import Account, RecurringTx, Transaction
from app.services.budget import cycle_start_day
from app.services.ledger import account_balances
from app.services.period import current_period, cycle_length, period_bounds
from app.services.recurring import occurrences
from app.services.usual import complete_periods_before, usual_totals

PAST_DAYS = 30


def _active_account_ids(db: Session, user_id: int) -> set[int]:
    return set(
        db.scalars(
            select(Account.id).where(Account.user_id == user_id, Account.archived_at.is_(None))
        ).all()
    )


def _day_start(d: date) -> datetime:
    return datetime.combine(d, time.min, tzinfo=LOCAL_TZ)


def total_balance(db: Session, user_id: int, before: datetime | None = None) -> int:
    """Saldo of the non-archived accounts (all rows, or only those before `before`)."""
    ids = _active_account_ids(db, user_id)
    balances = account_balances(db, user_id, before=before)
    return sum(v for k, v in balances.items() if k in ids)


def flexible_per_day(db: Session, user_id: int, day: int) -> tuple[int, int]:
    """(flexible spend per day, periods used): expenses that are not recurring rows over the
    last complete periods, divided once by their total number of days, rounded down."""
    used = complete_periods_before(db, user_id, current_period(day), day)
    if not used:
        return 0, 0
    spent = days = 0
    for p in used:
        start, end = period_bounds(p, day)
        spent += int(
            db.scalar(
                select(func.coalesce(func.sum(Transaction.amount), 0)).where(
                    Transaction.user_id == user_id,
                    Transaction.type == "expense",
                    or_(Transaction.source.is_(None), Transaction.source != "recurring"),
                    Transaction.occurred_at >= start,
                    Transaction.occurred_at <= end,
                )
            )
        )
        days += cycle_length(p, day)
    return spent // days, len(used)


def _past_balances(db: Session, user_id: int, today: date, today_balance: int) -> list[dict]:
    """End-of-day saldo of the last 30 days (today included), walked back from today.

    One query for the rows of those days; each day's net effect on the non-archived
    accounts is undone from the saldo of the day after it. Transfers between two active
    accounts net to zero, one-sided ones (adjustments) move the saldo.
    """
    ids = _active_account_ids(db, user_id)
    first = today - timedelta(days=PAST_DAYS - 1)
    rows = db.execute(
        select(
            Transaction.type,
            Transaction.account_id,
            Transaction.dest_account_id,
            Transaction.amount,
            Transaction.occurred_at,
        ).where(
            Transaction.user_id == user_id,
            Transaction.occurred_at >= _day_start(first),
            Transaction.occurred_at < _day_start(today + timedelta(days=1)),
        )
    ).all()
    delta: dict[date, int] = defaultdict(int)
    for kind, src, dst, amount, at in rows:
        d = at.astimezone(LOCAL_TZ).date()
        if kind == "income":
            delta[d] += amount if src in ids else 0
        elif kind == "expense":
            delta[d] -= amount if src in ids else 0
        else:
            delta[d] += (amount if dst in ids else 0) - (amount if src in ids else 0)
    out = []
    balance = today_balance
    for i in range(PAST_DAYS):
        d = today - timedelta(days=i)
        out.append({"date": d, "balance": balance})
        balance -= delta[d]
    out.reverse()
    return out


def forecast(db: Session, user_id: int, days: int) -> dict:
    today = now_local().date()
    tomorrow = today + timedelta(days=1)
    last = today + timedelta(days=days)
    day = cycle_start_day(db, user_id)

    # everything up to the end of today counts, so "past" and "start" agree on today
    start_balance = total_balance(db, user_id, before=_day_start(tomorrow))
    per_day, used = flexible_per_day(db, user_id, day)

    events: dict[date, list[dict]] = defaultdict(list)
    has_income = False
    items = db.scalars(
        select(RecurringTx).where(RecurringTx.user_id == user_id, RecurringTx.active.is_(True))
    ).all()
    for r in items:
        has_income = has_income or r.type == "income"
        # a payment due today or overdue has not been recorded yet (the daily job moves
        # `next_run` on once it has), so it lands on the first forecast day
        begin = min(r.next_run, tomorrow)
        for d in occurrences(r, begin, last):
            events[max(d, tomorrow)].append(
                {"description": r.description, "amount": r.amount, "type": r.type}
            )

    points = []
    balance = start_balance
    first_below_zero = None
    next_income = None
    for i in range(1, days + 1):
        d = today + timedelta(days=i)
        todays = events.get(d, [])
        for e in todays:
            balance += e["amount"] if e["type"] == "income" else -e["amount"]
            if e["type"] == "income" and next_income is None:
                next_income = d
        balance -= per_day
        if balance < 0 and first_below_zero is None:
            first_below_zero = d
        points.append({"date": d, "balance": balance, "events": todays})

    return {
        "start_balance": start_balance,
        "flexible_per_day": per_day,
        "periods_used": used,
        "has_recurring_income": has_income,
        "past": _past_balances(db, user_id, today, start_balance),
        "points": points,
        "first_below_zero": first_below_zero,
        "next_income": next_income,
    }


def emergency_fund(db: Session, user_id: int) -> dict:
    """Months of usual spending the saldo covers, in tenths (23 = "2,3 bulan")."""
    day = cycle_start_day(db, user_id)
    balance = total_balance(db, user_id)
    usual_expense, _income, used = usual_totals(db, user_id, current_period(day), day)
    tenths = balance * 10 // usual_expense if usual_expense > 0 and balance > 0 else None
    return {
        "balance": balance,
        "usual_monthly_expense": usual_expense,
        "periods_used": used,
        "months_tenths": tenths,
    }
