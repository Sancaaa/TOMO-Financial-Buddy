"""The plan (M18, pages.md 3.6 and 6): expected income, the budget workspace, "fill" and
"copy", and the period close.

Business rules only; `api/budgets.py` and `api/plan.py` are thin. Amounts are whole
rupiah; every division rounds down (D-25). A "plan" is always `plan_for_category`
(services/budget.py): the effective budget plus rollover, the same number the
overview and the alerts use.
"""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.clock import now_local
from app.models import Budget, Category, Transaction, User
from app.services.budget import (
    _spent_by_category,
    _status,
    apply_budget,
    cycle_start_day,
    effective_budget,
    overview,
    plan_for_category,
    resolve_period,
)
from app.services.goals import plan_rows
from app.services.insights import build_insights
from app.services.money import month_label
from app.services.period import current_period, period_bounds, prev_period
from app.services.usual import (
    _income_total,
    usual_expense_by_category,
    usual_totals,
)


# --- expected income (6.2) ----------------------------------------------------

def expected_income(db: Session, user: User, period: str) -> tuple[int, str]:
    """(amount, source): "period" override, "default", or "usual" (the average income).

    "none" with 0 when nothing is set and there is no complete period to average.
    """
    s = user.settings or {}
    overrides = s.get("expected_income_periods") or {}
    if period in overrides:
        return int(overrides[period]), "period"
    if s.get("expected_income") is not None:
        return int(s["expected_income"]), "default"
    _, income, used = usual_totals(db, user.id, period, cycle_start_day(db, user.id))
    return (income, "usual") if used else (0, "none")


def set_expected_income(
    db: Session, user: User, amount: int | None, period: str | None
) -> None:
    """Set or remove (amount None) the default, or one period's override."""
    s = dict(user.settings or {})  # copy: a JSON column does not see in-place changes
    if period is None:
        if amount is None:
            s.pop("expected_income", None)
        else:
            s["expected_income"] = amount
    else:
        overrides = dict(s.get("expected_income_periods") or {})
        if amount is None:
            overrides.pop(period, None)
        else:
            overrides[period] = amount
        if overrides:
            s["expected_income_periods"] = overrides
        else:
            s.pop("expected_income_periods", None)
    user.settings = s
    db.commit()


# --- shared rows --------------------------------------------------------------

def _expense_categories(db: Session, user_id: int) -> list[Category]:
    return list(
        db.scalars(
            select(Category)
            .where(Category.user_id == user_id, Category.type == "expense")
            .order_by(Category.name)
        ).all()
    )


def _income_categories(db: Session, user_id: int) -> list[Category]:
    return list(
        db.scalars(
            select(Category)
            .where(Category.user_id == user_id, Category.type == "income")
            .order_by(Category.name)
        ).all()
    )


def _received_by_category(db: Session, period: str, user_id: int, day: int) -> dict[int | None, int]:
    start, end = period_bounds(period, day)
    rows = db.execute(
        select(Transaction.category_id, func.coalesce(func.sum(Transaction.amount), 0))
        .where(
            Transaction.user_id == user_id,
            Transaction.type == "income",
            Transaction.occurred_at >= start,
            Transaction.occurred_at <= end,
        )
        .group_by(Transaction.category_id)
    ).all()
    return {cid: int(total) for cid, total in rows}


def _income_plan_rows(db: Session, user_id: int, period: str, day: int) -> tuple[list[dict], dict]:
    received_by = _received_by_category(db, period, user_id, day)
    income_overrides = {
        b.category_id: int(b.amount)
        for b in db.scalars(
            select(Budget).where(
                Budget.user_id == user_id,
                Budget.period == period,
                Budget.category_id.is_not(None),
            )
        ).all()
    }
    income_rows = []
    for cat in _income_categories(db, user_id):
        if cat.id in income_overrides:
            plan, src = income_overrides[cat.id], "override"
        elif cat.monthly_budget:
            plan, src = int(cat.monthly_budget), "default"
        else:
            plan, src = 0, "none"
        income_rows.append(
            {
                "category_id": cat.id,
                "name": cat.name,
                "icon": cat.icon,
                "color": cat.color,
                "received": received_by.get(cat.id, 0),
                "plan": plan,
                "plan_source": src,
                "base": plan if plan else None,
                "default": cat.monthly_budget,
            }
        )
    income_total = {
        "plan": sum(r["plan"] for r in income_rows),
        "received": sum(r["received"] for r in income_rows),
    }
    return income_rows, income_total


def _next_period(period: str) -> str:
    year, mon = (int(x) for x in period.split("-"))
    return f"{year + 1:04d}-01" if mon == 12 else f"{year:04d}-{mon + 1:02d}"


# --- workspace (6.1) ----------------------------------------------------------

def workspace(db: Session, user: User, period: str | None) -> dict:
    period, day = resolve_period(db, user.id, period)
    start, end = period_bounds(period, day)
    previous = prev_period(period)

    spent_by = _spent_by_category(db, period, user.id, day)
    prev_spent = _spent_by_category(db, previous, user.id, day)
    usual_by, usual_periods = usual_expense_by_category(db, user.id, period, day)

    rows = []
    unbudgeted = spent_by.get(None, 0)  # uncategorised spending has no plan by nature
    for cat in _expense_categories(db, user.id):
        plan, source, rolled = plan_for_category(db, cat, period, user.id, prev_spent)
        spent = spent_by.get(cat.id, 0)
        has_plan = bool(plan)
        if not has_plan:
            unbudgeted += spent
        rows.append(
            {
                "category_id": cat.id,
                "name": cat.name,
                "icon": cat.icon,
                "color": cat.color,
                "usual": usual_by.get(cat.id, 0),
                "previous": prev_spent.get(cat.id, 0),
                "spent": spent,
                "plan": plan or 0,
                "plan_source": source,
                # The limit the user typed (no rollover) and the "seterusnya" value under it,
                # so the web can open the cell on the typed number and undo an edit exactly.
                "base": plan - rolled if plan else None,
                "default": cat.monthly_budget,
                "rollover": cat.budget_rollover,
                "rollover_amount": rolled,
                # no plan, nothing left: a category without a limit is not "over" by its spending
                "left": plan - spent if has_plan else None,
                "status": _status(spent, plan) if has_plan else "none",
            }
        )

    total = {
        "usual": sum(r["usual"] for r in rows),
        "previous": sum(r["previous"] for r in rows),
        "spent": sum(r["spent"] for r in rows),
        "plan": sum(r["plan"] for r in rows),
    }
    # left of the planned rows only; unplanned spending is in `unbudgeted`, not "over a plan"
    total["left"] = sum(r["left"] for r in rows if r["left"] is not None)

    income_rows, income_total = _income_plan_rows(db, user.id, period, day)

    if income_total["plan"] > 0:
        amount, source = income_total["plan"], "categories"
    else:
        amount, source = expected_income(db, user, period)
    # What the goals ask of this period, seen from the later of this and the running
    # period (a goal's need never looks backwards). Only goals with a date and something
    # left count; a goal without a date has no need per period.
    goal_rows = plan_rows(db, user.id, day, period, as_of=max(period, current_period(day)))
    goals_need = sum(g["need"] for g in goal_rows)
    safe = overview(db, user.id, period).safe_to_spend if period == current_period(day) else None

    return {
        "period": period,
        "label": month_label(period),
        "start": start.date(),
        "end": end.date(),
        "next_period": _next_period(period),
        "expected_income": amount,
        "expected_income_source": source,
        "total_plan": total["plan"],
        "goals_need": goals_need,
        "goals": goal_rows,
        "unallocated": amount - total["plan"] - goals_need,
        "safe_per_day": safe,
        "usual_periods": usual_periods,
        "rows": rows,
        "income_rows": income_rows,
        "income_total": income_total,
        "unbudgeted": {"spent": unbudgeted},
        "total": total,
    }


# --- fill and copy (6.1) ------------------------------------------------------

def fill_budgets(
    db: Session,
    user: User,
    period: str,
    source: str,
    scope: str,
    category_ids: list[int] | None,
) -> int:
    """Write the usual ("usual") or the previous period's plan ("previous") as budgets.

    scope "forever" writes the category default (`monthly_budget`); "period" writes an
    override for `period` only. A category whose value is 0 / missing is skipped, not
    set to 0. All or nothing: ids are checked first, one commit at the end.
    "previous" copies the plan the user SET (override, else default) and not the
    rollover part: rollover is recomputed every period, so copying it would count it
    twice. Returns the number of rows written. ValueError = a 422 message.
    """
    cats = _expense_categories(db, user.id)
    if category_ids is not None:
        wanted = set(category_ids)
        cats = [c for c in cats if c.id in wanted]
        if len(cats) != len(wanted):  # foreign, missing or income category
            raise ValueError("Kategori tidak ditemukan")

    day = cycle_start_day(db, user.id)
    if source == "usual":
        values, used = usual_expense_by_category(db, user.id, period, day)
        if used == 0:
            raise ValueError("Belum ada periode lengkap untuk dihitung rata-ratanya")
    else:
        prev = prev_period(period)
        values = {c.id: effective_budget(db, c.id, prev, user.id, c) for c in cats}

    count = 0
    for cat in cats:
        value = values.get(cat.id)
        if not value:
            continue
        apply_budget(db, cat.id, value, user.id, period if scope == "period" else None)
        count += 1
    db.commit()
    return count


# --- period close (6.7) -------------------------------------------------------

def last_finished_period(day: int) -> str:
    """The cycle just before the one that holds today."""
    return prev_period(current_period(day))


def period_close(db: Session, user: User, period: str | None) -> dict:
    """Plan vs actual of a finished period. A view: nothing is stored or locked.

    ValueError("Periode ini belum selesai") when the period has not ended.
    """
    day = cycle_start_day(db, user.id)
    period = period or last_finished_period(day)
    start, end = period_bounds(period, day)
    if end >= now_local():
        raise ValueError("Periode ini belum selesai")

    spent_by = _spent_by_category(db, period, user.id, day)
    prev_spent = _spent_by_category(db, prev_period(period), user.id, day)

    rows = []
    unbudgeted = spent_by.get(None, 0)
    plan_total = 0
    for cat in _expense_categories(db, user.id):
        plan, _source, _rolled = plan_for_category(db, cat, period, user.id, prev_spent)
        plan = plan or None
        actual = spent_by.get(cat.id, 0)
        if plan is None:
            unbudgeted += actual
            if actual == 0:
                continue
        else:
            plan_total += plan
        rows.append(
            {
                "category_id": cat.id,
                "name": cat.name,
                "plan": plan,  # null: the category had no limit, so there is no difference either
                "actual": actual,
                "diff": plan - actual if plan is not None else None,
            }
        )

    _, income_total = _income_plan_rows(db, user.id, period, day)
    if income_total["plan"] > 0:
        amount, source = income_total["plan"], "categories"
    else:
        amount, source = expected_income(db, user, period)
    return {
        "period": period,
        "label": month_label(period),
        "start": start.date(),
        "end": end.date(),
        "income": {
            "expected": amount,
            "expected_source": source,
            "actual": _income_total(db, user.id, period, day),
        },
        "expense": {"plan": plan_total, "actual": sum(spent_by.values())},
        "rows": rows,
        "unbudgeted_actual": unbudgeted,
        # `need` is what each goal asks of one period TODAY (not rebuilt as it was back then:
        # the saved amount of that time is not stored); `deposited` is the net deposits
        # recorded inside this period.
        "goals": plan_rows(db, user.id, day, period, as_of=current_period(day)),
        # Up to three highlights from the shared insight service (pages.md 5.6, 6.7).
        "highlights": build_insights(db, user.id, month=period, limit=3)["items"],
    }
