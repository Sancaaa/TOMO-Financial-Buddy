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

from datetime import timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.clock import now_local
from app.models import Transaction
from app.services.budget import _spent_by_category
from app.services.period import period_bounds, prev_period

# A user with a first row decades ago would loop for ever otherwise; 20 years is plenty.
_MAX_LOOKBACK = 240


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


def _income_total(db: Session, user_id: int, period: str, day: int) -> int:
    start, end = period_bounds(period, day)
    return int(
        db.scalar(
            select(func.coalesce(func.sum(Transaction.amount), 0)).where(
                Transaction.user_id == user_id,
                Transaction.type == "income",
                Transaction.occurred_at >= start,
                Transaction.occurred_at <= end,
            )
        )
    )


def usual_expense_by_category(
    db: Session, user_id: int, period: str, day: int, n: int = 3
) -> tuple[dict[int | None, int], int]:
    """({category_id or None: usual expense}, periods_used). Uncategorised is key None."""
    used = complete_periods_before(db, user_id, period, day, n)
    if not used:
        return {}, 0
    sums: dict[int | None, int] = {}
    for p in used:
        for cid, total in _spent_by_category(db, p, user_id, day).items():
            sums[cid] = sums.get(cid, 0) + total
    return {cid: total // len(used) for cid, total in sums.items()}, len(used)


def usual_totals(
    db: Session, user_id: int, period: str, day: int, n: int = 3
) -> tuple[int, int, int]:
    """(usual_expense, usual_income, periods_used); 0, 0, 0 with no complete period.

    The expense total is the sum of whole periods divided once, not the sum of the
    per-category averages, so it is not off by the rounding of each category.
    """
    used = complete_periods_before(db, user_id, period, day, n)
    if not used:
        return 0, 0, 0
    expense = sum(sum(_spent_by_category(db, p, user_id, day).values()) for p in used)
    income = sum(_income_total(db, user_id, p, day) for p in used)
    return expense // len(used), income // len(used), len(used)
