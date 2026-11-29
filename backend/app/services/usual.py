"""The usual (pages.md 5.1): what a user normally spends and earns in one period.

The ONE place this is computed. The budget workspace, expected income, "isi dari
rata-rata" and (M19) the comparisons all call it, so two screens never disagree.

Usual = the average of the last N COMPLETE periods before a given one, rounded down
(`//`, D-25). Periods that ended before the user's first row do not count, so a new
user is not compared against zeros.

Same-day-of-cycle comparison (spending to day 12 of this cycle against the usual to
day 12) is for the comparison screens (M19). It is NOT needed here: the plan
workspace compares whole periods with whole periods.
"""

from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.clock import now_local
from app.models import Transaction
from app.services.budget import _spent_by_category
from app.services.period import cycle_length, period_bounds, prev_period

# A user with a first row decades ago would loop for ever otherwise; 20 years is plenty.
_MAX_LOOKBACK = 240


def same_day_cutoff(period: str, day: int, today: date | None = None) -> int | None:
    """Elapsed days (1..cycle_length-1) when `period` is still running, else None.

    During an unfinished cycle, comparing spending to day 12 against whole past periods
    would always read "down" (pages.md 5.1). On or after the final day of the cycle,
    whole periods are compared instead.
    """
    start, end = period_bounds(period, day)
    ref = today or now_local().date()
    if ref < start.date() or ref >= end.date():
        return None
    elapsed = (ref - start.date()).days + 1
    return elapsed if elapsed < cycle_length(period, day) else None


def capped_bounds(period: str, day: int, cutoff_days: int | None) -> tuple[datetime, datetime]:
    """Period bounds, optionally stopped at the end of local day `cutoff_days` of the cycle."""
    start, end = period_bounds(period, day)
    if cutoff_days is None:
        return start, end
    cap = start + timedelta(days=cutoff_days) - timedelta(microseconds=1)
    return start, min(end, cap)


def complete_periods_before(
    db: Session, user_id: int, period: str, day: int, n: int = 3
) -> list[str]:
    """Up to `n` labels of the finished periods just before `period`, newest first.

    Never `period` itself. A period that has not ended yet is skipped too (asking for
    next period's usual must not average the running one). Stops at the period that
    ends before the user's first row; empty when the user has no rows at all.
    """
    first = db.scalar(
        select(func.min(Transaction.occurred_at)).where(Transaction.user_id == user_id)
    )
    if first is None:
        return []
    if first.tzinfo is None:  # SQLite hands back naive UTC
        first = first.replace(tzinfo=timezone.utc)
    now = now_local()
    found: list[str] = []
    p = period
    for _ in range(_MAX_LOOKBACK):
        p = prev_period(p)
        _, end = period_bounds(p, day)
        if end < first:
            break
        if end >= now:
            continue
        found.append(p)
        if len(found) == n:
            break
    return found


def _income_total(
    db: Session,
    user_id: int,
    period: str,
    day: int,
    cutoff_days: int | None = None,
    account_ids: list[int] | None = None,
) -> int:
    start, end = capped_bounds(period, day, cutoff_days)
    stmt = select(func.coalesce(func.sum(Transaction.amount), 0)).where(
        Transaction.user_id == user_id,
        Transaction.type == "income",
        Transaction.occurred_at >= start,
        Transaction.occurred_at <= end,
    )
    if account_ids:
        stmt = stmt.where(Transaction.account_id.in_(account_ids))
    return int(db.scalar(stmt))


def _expense_by_category_window(
    db: Session,
    user_id: int,
    start: datetime,
    end: datetime,
    account_ids: list[int] | None = None,
) -> dict[int | None, int]:
    stmt = (
        select(Transaction.category_id, func.coalesce(func.sum(Transaction.amount), 0))
        .where(
            Transaction.user_id == user_id,
            Transaction.type == "expense",
            Transaction.occurred_at >= start,
            Transaction.occurred_at <= end,
        )
        .group_by(Transaction.category_id)
    )
    if account_ids:
        stmt = stmt.where(Transaction.account_id.in_(account_ids))
    return {cid: int(total) for cid, total in db.execute(stmt).all()}


def usual_expense_by_category(
    db: Session,
    user_id: int,
    period: str,
    day: int,
    n: int = 3,
    cutoff_days: int | None = None,
    account_ids: list[int] | None = None,
) -> tuple[dict[int | None, int], int]:
    """({category_id or None: usual expense}, periods_used). Uncategorised is key None."""
    used = complete_periods_before(db, user_id, period, day, n)
    if not used:
        return {}, 0
    sums: dict[int | None, int] = {}
    for p in used:
        if cutoff_days is None and not account_ids:
            by_cat = _spent_by_category(db, p, user_id, day)
        else:
            start, end = capped_bounds(p, day, cutoff_days)
            by_cat = _expense_by_category_window(db, user_id, start, end, account_ids)
        for cid, total in by_cat.items():
            sums[cid] = sums.get(cid, 0) + total
    return {cid: total // len(used) for cid, total in sums.items()}, len(used)


def usual_totals(
    db: Session,
    user_id: int,
    period: str,
    day: int,
    n: int = 3,
    cutoff_days: int | None = None,
    account_ids: list[int] | None = None,
) -> tuple[int, int, int]:
    """(usual_expense, usual_income, periods_used); 0, 0, 0 with no complete period.

    The expense total is the sum of whole periods divided once, not the sum of the
    per-category averages, so it is not off by the rounding of each category.
    """
    used = complete_periods_before(db, user_id, period, day, n)
    if not used:
        return 0, 0, 0
    expense = 0
    income = 0
    for p in used:
        if cutoff_days is None and not account_ids:
            expense += sum(_spent_by_category(db, p, user_id, day).values())
        else:
            start, end = capped_bounds(p, day, cutoff_days)
            expense += sum(_expense_by_category_window(db, user_id, start, end, account_ids).values())
        income += _income_total(db, user_id, p, day, cutoff_days, account_ids)
    return expense // len(used), income // len(used), len(used)


def usual_expense_by_account(
    db: Session,
    user_id: int,
    period: str,
    day: int,
    n: int = 3,
    cutoff_days: int | None = None,
) -> tuple[dict[int | None, int], int]:
    """({account_id or None: usual expense}, periods_used) for Akun cards (pages.md 4)."""
    used = complete_periods_before(db, user_id, period, day, n)
    if not used:
        return {}, 0
    sums: dict[int | None, int] = {}
    for p in used:
        start, end = capped_bounds(p, day, cutoff_days)
        rows = db.execute(
            select(Transaction.account_id, func.coalesce(func.sum(Transaction.amount), 0))
            .where(
                Transaction.user_id == user_id,
                Transaction.type == "expense",
                Transaction.occurred_at >= start,
                Transaction.occurred_at <= end,
            )
            .group_by(Transaction.account_id)
        ).all()
        for acc_id, total in rows:
            sums[acc_id] = sums.get(acc_id, 0) + int(total)
    return {acc_id: total // len(used) for acc_id, total in sums.items()}, len(used)
