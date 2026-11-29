"""Goals and sinking funds (M18, pages.md 6.4): what is left, what a period must set aside,
how fast the user is going, and when the target will be reached.

The ONE place these numbers are computed: the goals page, the plan workspace, the period
close and the safe-to-spend reserve all call it. Amounts are whole rupiah; every division
rounds down (D-25). The "estimated period" is an integer ceiling written as a comparison
(`saved + k * pace >= target`), not a new rounding rule.
"""

from collections import defaultdict
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import LOCAL_TZ
from app.models import GoalDeposit, SavingGoal
from app.services.ledger import account_balances
from app.services.money import month_label
from app.services.period import (
    add_periods,
    current_period,
    period_bounds,
    period_of,
    periods_between,
)
from app.services.usual import complete_periods_before

# A pace of 1 rupiah against a huge target would give an absurd date; past 100 years we say
# "cannot be estimated" instead.
_MAX_ETA_PERIODS = 1200


def saved_amount(g: SavingGoal, balances: dict[int, int]) -> int:
    """Progress: the linked account's balance (D-26), else the manual counter."""
    return balances.get(g.account_id, 0) if g.account_id is not None else g.saved_amount


def deposits_by_period(
    db: Session, user_id: int, periods: list[str], day: int
) -> dict[tuple[int, str], int]:
    """{(goal_id, period): net deposits} for the given periods, one query.

    Withdrawals are negative, so they count against the pace and the deposited-this-period.
    """
    if not periods:
        return {}
    since, _ = period_bounds(min(periods), day)
    _, until = period_bounds(max(periods), day)
    wanted = set(periods)
    sums: dict[tuple[int, str], int] = defaultdict(int)
    rows = db.execute(
        select(GoalDeposit.goal_id, GoalDeposit.amount, GoalDeposit.occurred_at).where(
            GoalDeposit.user_id == user_id,
            GoalDeposit.occurred_at >= since,
            GoalDeposit.occurred_at <= until,
        )
    ).all()
    for goal_id, amount, occurred_at in rows:
        label = period_of(occurred_at.astimezone(LOCAL_TZ).date(), day)
        if label in wanted:
            sums[(goal_id, label)] += amount
    return dict(sums)


def need_numbers(
    g: SavingGoal, saved: int, period: str, day: int
) -> tuple[int, int | None, int | None]:
    """(remaining, periods_left, need_per_period) as seen from `period`.

    periods_left counts the cycles from `period` through the one that holds the target
    date, both included; 1 when the date is in `period` or already past. need_per_period
    is remaining // periods_left, except in the last period where it is simply what is
    left, so the target is still reached. Both are None without a date.
    """
    remaining = max(0, g.target_amount - saved)
    if g.target_date is None:
        return remaining, None, None
    left = max(1, periods_between(period, period_of(g.target_date, day)))
    return remaining, left, remaining if left == 1 else remaining // left


def goal_numbers(
    db: Session,
    user_id: int,
    goals: list[SavingGoal],
    balances: dict[int, int],
    day: int,
    period: str | None = None,
    with_pace: bool = True,
) -> dict[int, dict]:
    """Server-side numbers of every goal, keyed by goal id.

    `period` is the cycle the need is seen from (default: the running one); the plan
    workspace passes the next period when it shows that one. Pace and the estimate always
    look back from the running period, so `with_pace=False` skips their queries.
    """
    now_period = current_period(day)
    period = period or now_period
    used = complete_periods_before(db, user_id, now_period, day) if with_pace else []
    sums = deposits_by_period(db, user_id, used + [period], day)
    out: dict[int, dict] = {}
    for g in goals:
        saved = saved_amount(g, balances)
        remaining, left, need = need_numbers(g, saved, period, day)
        pace = None
        # Only the periods the goal existed in: a goal made last month must not have its
        # pace divided by two earlier months in which it could not receive anything.
        g_used = [p for p in used if period_bounds(p, day)[1] >= g.created_at]
        if g_used:
            total = sum(sums.get((g.id, p), 0) for p in g_used)
            pace = total // len(g_used) if total > 0 else None
        eta_period = None
        if remaining == 0:
            eta_period = now_period  # already reached
        elif pace is not None:
            k = max(1, (remaining + pace - 1) // pace)  # first k with saved + k * pace >= target
            if k <= _MAX_ETA_PERIODS:
                eta_period = add_periods(now_period, k - 1)  # k = 1 is the running period
        out[g.id] = {
            "remaining": remaining,
            "periods_left": left,
            "need_per_period": need,
            "pace": pace,
            "eta_period": eta_period,
            "eta_label": month_label(eta_period) if eta_period else None,
            "deposited_this_period": sums.get((g.id, period), 0),
        }
    return out


def plan_rows(
    db: Session, user_id: int, day: int, period: str, as_of: str | None = None
) -> list[dict]:
    """[{goal_id, name, kind, need, deposited}] for the plan workspace and the period close.

    `need` is the need per period seen from `as_of` (default `period`): what the goal asks
    of one period from now on. `deposited` is the net deposits inside `period`. A goal is
    listed when it asks for something (it has a date and is not reached) or when something
    was deposited in the period.
    """
    goals = list(
        db.scalars(
            select(SavingGoal).where(SavingGoal.user_id == user_id).order_by(SavingGoal.created_at)
        ).all()
    )
    balances = account_balances(db, user_id)
    sums = deposits_by_period(db, user_id, [period], day)
    rows = []
    for g in goals:
        _, _, need = need_numbers(g, saved_amount(g, balances), as_of or period, day)
        deposited = sums.get((g.id, period), 0)
        if (need or 0) > 0 or deposited != 0:
            rows.append(
                {
                    "goal_id": g.id,
                    "name": g.name,
                    "kind": g.kind,
                    "need": need or 0,
                    "deposited": deposited,
                }
            )
    return rows


def reserved_goals(db: Session, user_id: int, period: str, day: int) -> int:
    """What the safe-to-spend holds back for goals: per goal with `reserve_in_safe`,
    max(0, need this period - deposited this period)."""
    goals = list(
        db.scalars(
            select(SavingGoal).where(
                SavingGoal.user_id == user_id,
                SavingGoal.reserve_in_safe.is_(True),
                SavingGoal.target_date.is_not(None),
            )
        ).all()
    )
    if not goals:
        return 0
    balances = account_balances(db, user_id)
    sums = deposits_by_period(db, user_id, [period], day)
    total = 0
    for g in goals:
        _, _, need = need_numbers(g, saved_amount(g, balances), period, day)
        total += max(0, (need or 0) - sums.get((g.id, period), 0))
    return total


def record_deposit(
    db: Session, user_id: int, goal_id: int, amount: int, transaction_id: int | None,
    occurred_at: datetime,
) -> None:
    """Add a history row; the caller commits."""
    db.add(
        GoalDeposit(
            user_id=user_id,
            goal_id=goal_id,
            amount=amount,
            occurred_at=occurred_at,
            transaction_id=transaction_id,
        )
    )
