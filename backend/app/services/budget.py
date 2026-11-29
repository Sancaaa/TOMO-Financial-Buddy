"""Perhitungan budget: budget efektif, progress per kategori, safe-to-spend, proyeksi.

Sumber budget:
- default per-kategori  = `Category.monthly_budget`
- override per-periode  = tabel `budgets` (category_id, period='YYYY-MM')
- budget TOTAL          = tabel `budgets` (category_id NULL; period NULL default / 'YYYY-MM' override)
"""

from dataclasses import dataclass, field
from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.clock import now_local
from app.models import Budget, Category, RecurringTx, Transaction, User
from app.services.money import percent
from app.services.period import current_period, cycle_length, period_bounds, prev_period
from app.services.recurring import occurrences


@dataclass
class CategoryBudget:
    category_id: int
    name: str
    budget: int
    spent: int
    remaining: int
    pct: int
    status: str  # ok | warn | over
    exhaust_day: int | None = None  # perkiraan tanggal budget kategori ini habis


@dataclass
class BudgetOverview:
    period: str
    total_budget: int | None
    total_budget_explicit: bool
    total_spent: int
    total_remaining: int | None
    safe_to_spend: int | None
    days_left: int
    day_today: int
    days_in_month: int
    exhaust_day: int | None
    unbudgeted_spent: int = 0  # belanja di kategori tanpa budget
    reserved_recurring: int = 0  # tagihan rutin belum jatuh tempo bln ini
    reserved_goals: int = 0  # setoran target / dana sisihan periode ini yang belum disetor
    avg_daily_spend: int | None = None  # rata-rata belanja/hari, dibulatkan ke bawah
    projected_month_total: int | None = None  # proyeksi total akhir bulan, dibulatkan ke bawah
    categories: list[CategoryBudget] = field(default_factory=list)


def cycle_start_day(db: Session, user_id: int) -> int:
    """Hari mulai siklus budget user (1..28). 1 = bulan kalender biasa (default)."""
    user = db.get(User, user_id)
    d = (user.settings or {}).get("cycle_start_day") if user else None
    return d if isinstance(d, int) and 1 <= d <= 28 else 1


def set_cycle_start_day(db: Session, user_id: int, day: int | None) -> None:
    """Set/hapus hari mulai siklus. day None atau <=1 → kembali ke bulan kalender."""
    user = db.get(User, user_id)
    if user is None:
        return
    s = dict(user.settings or {})
    if day is None or day <= 1:
        s.pop("cycle_start_day", None)
    else:
        s["cycle_start_day"] = min(day, 28)
    user.settings = s
    db.commit()


def resolve_period(db: Session, user_id: int, month: str | None) -> tuple[str, int]:
    """(period label, cycle start day). Without a label: the cycle that holds today (D-40)."""
    day = cycle_start_day(db, user_id)
    return month or current_period(day), day


def _spent_by_category(
    db: Session, period: str, user_id: int, day: int = 1
) -> dict[int | None, int]:
    start, end = period_bounds(period, day)
    rows = db.execute(
        select(Transaction.category_id, func.coalesce(func.sum(Transaction.amount), 0))
        .where(
            Transaction.user_id == user_id,
            Transaction.type == "expense",
            Transaction.occurred_at >= start,
            Transaction.occurred_at <= end,
        )
        .group_by(Transaction.category_id)
    ).all()
    return {cid: int(total) for cid, total in rows}


def _status(spent: int, budget: int) -> str:
    """ok / warn / over from exact integer comparisons, never from a rounded percentage.

    over at 100% or more; warn from 70% (spent * 100 >= budget * 70); budget must be > 0.
    """
    if spent >= budget:
        return "over"
    if spent * 100 >= budget * 70:
        return "warn"
    return "ok"


def _exhaust_day(
    budget: int | None,
    spent: int,
    day_today: int,
    cycle_len: int,
    start_date: date,
) -> int | None:
    """Tanggal (day-of-month) perkiraan budget habis. None bila tak relevan.

    `day_today`/`cycle_len` adalah posisi & panjang dalam siklus; hasil dikonversi
    ke tanggal kalender via `start_date` agar tetap masuk akal saat siklus custom
    melintasi batas bulan.
    """
    if budget is None or budget <= 0 or spent <= 0 or day_today <= 0:
        return None
    # days left at the current pace = (budget - spent) / (spent / day_today), rounded down
    pos = day_today + (budget - spent) * day_today // spent
    pos = min(max(pos, day_today), cycle_len)
    return (start_date + timedelta(days=pos - 1)).day


def _pending_recurring_expense(
    db: Session, user_id: int, today: date, period_end: date
) -> int:
    """Total recurring pengeluaran yang belum jatuh tempo di sisa periode ini.

    Dipakai menyisihkan tagihan rutin (kos, langganan) dari "sisa aman", supaya
    safe-to-spend tidak menjanjikan uang yang sebenarnya sudah teralokasi.
    """
    rows = db.scalars(
        select(RecurringTx).where(
            RecurringTx.user_id == user_id,
            RecurringTx.active.is_(True),
            RecurringTx.type == "expense",
            RecurringTx.next_run <= period_end,
        )
    ).all()
    # a weekly bill counts every time it falls in the rest of the period
    return sum(r.amount * len(occurrences(r, today, period_end)) for r in rows)


def effective_budget(
    db: Session,
    category_id: int | None,
    period: str,
    user_id: int,
    category: Category | None = None,
) -> int | None:
    override = db.scalar(
        select(Budget).where(
            Budget.user_id == user_id,
            Budget.category_id == category_id,
            Budget.period == period,
        )
    )
    if override is not None:
        return override.amount
    if category_id is not None:
        cat = category or db.get(Category, category_id)
        return cat.monthly_budget if cat and cat.monthly_budget is not None else None
    # total: default berulang (period NULL)
    default = db.scalar(
        select(Budget).where(
            Budget.user_id == user_id,
            Budget.category_id.is_(None),
            Budget.period.is_(None),
        )
    )
    return default.amount if default is not None else None


def plan_for_category(
    db: Session,
    cat: Category,
    period: str,
    user_id: int,
    prev_spent: dict[int | None, int],
) -> tuple[int | None, str, int]:
    """(plan, source, rollover part) of an expense category for a period.

    plan = the effective budget (override, else default) plus last period's positive
    leftover when the category rolls over. `source` is "override" | "default" | "none"
    and describes the base amount only. `prev_spent` is `_spent_by_category` of the
    previous period, passed in so a caller looping over categories queries it once.
    The overview and the plan workspace both call this: one definition of "the plan".
    """
    base = effective_budget(db, cat.id, period, user_id, cat)
    if base is None:
        return None, "none", 0
    has_override = db.scalar(
        select(Budget.id).where(
            Budget.user_id == user_id,
            Budget.category_id == cat.id,
            Budget.period == period,
        )
    )
    source = "override" if has_override is not None else "default"
    rolled = 0
    if cat.budget_rollover:
        prev_budget = effective_budget(db, cat.id, prev_period(period), user_id, cat)
        if prev_budget:
            leftover = prev_budget - prev_spent.get(cat.id, 0)
            if leftover > 0:
                rolled = leftover
    return base + rolled, source, rolled


def overview(db: Session, user_id: int, period: str | None = None) -> BudgetOverview:
    period, day = resolve_period(db, user_id, period)
    start, end = period_bounds(period, day)
    days_in_month = cycle_length(period, day)  # panjang siklus
    now = now_local()
    is_current = start <= now <= end
    if is_current:
        day_today = (now.date() - start.date()).days + 1
        days_left = max(days_in_month - day_today + 1, 0)
    else:
        day_today = days_in_month
        days_left = 0

    spent_by_cat = _spent_by_category(db, period, user_id, day)
    all_spent = sum(spent_by_cat.values())

    previous = prev_period(period)

    categories: list[CategoryBudget] = []
    sum_cat_budget = 0
    sum_budgeted_spent = 0  # belanja di kategori yang punya budget saja
    expense_cats = db.scalars(
        select(Category).where(
            Category.user_id == user_id, Category.type == "expense"
        ).order_by(Category.name)
    ).all()
    # one query for last period's spending, and only when some category rolls over
    prev_spent = (
        _spent_by_category(db, previous, user_id, day)
        if any(c.budget_rollover for c in expense_cats)
        else {}
    )
    for cat in expense_cats:
        budget, _source, _rolled = plan_for_category(db, cat, period, user_id, prev_spent)
        spent = spent_by_cat.get(cat.id, 0)
        if budget is None and spent == 0:
            continue
        if budget:
            sum_cat_budget += budget
            sum_budgeted_spent += spent
        b = budget or 0
        pct = percent(spent, b)
        cat_exhaust = (
            _exhaust_day(b, spent, day_today, days_in_month, start.date())
            if is_current
            else None
        )
        categories.append(
            CategoryBudget(
                category_id=cat.id,
                name=cat.name,
                budget=b,
                spent=spent,
                remaining=b - spent,
                pct=pct,
                status=_status(spent, b) if b > 0 else "ok",
                exhaust_day=cat_exhaust,
            )
        )

    # Cakupan total_spent harus sama dengan total_budget agar sisa & safe-to-spend
    # koheren:
    #   - total eksplisit → payung untuk semua belanja → total_spent = all_spent
    #   - total diturunkan (jumlah budget kategori) → hanya belanja di kategori
    #     berbudget yang dihitung (belanja tak-berbudget tidak menggerus envelope)
    explicit_total = effective_budget(db, None, period, user_id)
    if explicit_total is not None:
        total_budget = explicit_total
        total_spent = all_spent
    elif sum_cat_budget > 0:
        total_budget = sum_cat_budget
        total_spent = sum_budgeted_spent
    else:
        total_budget = None
        total_spent = all_spent

    total_remaining = (total_budget - total_spent) if total_budget is not None else None

    # Sisihkan tagihan rutin yang belum jatuh tempo dari "sisa aman" agar jujur.
    reserved_recurring = 0
    reserved_goals = 0
    safe_to_spend = None
    if total_budget is not None and days_left > 0:
        reserved_recurring = _pending_recurring_expense(
            db, user_id, now.date(), end.date()
        )
        # imported here: services/goals -> usual -> this module would be a cycle at import time
        from app.services.goals import reserved_goals as _reserved_goals

        reserved_goals = _reserved_goals(db, user_id, period, day)
        remaining_after = total_budget - total_spent - reserved_recurring - reserved_goals
        # rounded down: never promise more per day than there is
        safe_to_spend = max(remaining_after, 0) // days_left

    exhaust_day = (
        _exhaust_day(total_budget, total_spent, day_today, days_in_month, start.date())
        if is_current
        else None
    )

    # Belanja di kategori tanpa budget = titik buta yang tidak menggerus envelope.
    unbudgeted_spent = all_spent - sum_budgeted_spent

    # Rata-rata & proyeksi jalan tanpa perlu budget (pakai total belanja sebenarnya).
    avg_daily_spend = None
    projected_month_total = None
    if is_current and day_today > 0:
        avg_daily_spend = all_spent // day_today
        # multiply first, divide once: floor(all_spent * days / day_today)
        projected_month_total = all_spent * days_in_month // day_today

    return BudgetOverview(
        period=period,
        total_budget=total_budget,
        total_budget_explicit=explicit_total is not None,
        total_spent=total_spent,
        total_remaining=total_remaining,
        safe_to_spend=safe_to_spend,
        days_left=days_left,
        day_today=day_today,
        days_in_month=days_in_month,
        exhaust_day=exhaust_day,
        unbudgeted_spent=unbudgeted_spent,
        reserved_recurring=reserved_recurring,
        reserved_goals=reserved_goals,
        avg_daily_spend=avg_daily_spend,
        projected_month_total=projected_month_total,
        categories=categories,
    )


def apply_budget(
    db: Session,
    category_id: int | None,
    amount: int | None,
    user_id: int,
    period: str | None = None,
) -> None:
    """Set/hapus budget (dibatasi ke `user_id`), TANPA commit: the caller commits.

    A bulk caller (the plan "fill" action) writes many rows and commits once, so it
    is all or nothing.

    category_id None + period None  → budget TOTAL default (tabel budgets).
    category_id set  + period None  → set Category.monthly_budget (default per-kategori).
    period 'YYYY-MM'                → override (tabel budgets).
    amount None → hapus override / kosongkan default.
    """
    if category_id is not None and period is None:
        cat = db.get(Category, category_id)
        if cat is not None and cat.user_id == user_id:
            cat.monthly_budget = amount
        return

    existing = db.scalar(
        select(Budget).where(
            Budget.user_id == user_id,
            Budget.category_id == category_id,
            Budget.period == period,
        )
    )
    if amount is None:
        if existing is not None:
            db.delete(existing)
    elif existing is not None:
        existing.amount = amount
    else:
        db.add(Budget(user_id=user_id, category_id=category_id, period=period, amount=amount))


def set_budget(
    db: Session,
    category_id: int | None,
    amount: int | None,
    user_id: int,
    period: str | None = None,
) -> None:
    """apply_budget + commit (one cell edited)."""
    apply_budget(db, category_id, amount, user_id, period)
    db.commit()
