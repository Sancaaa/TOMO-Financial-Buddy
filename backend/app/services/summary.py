from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.clock import LOCAL_TZ
from app.models import Category, Receipt, Transaction
from app.services.money import percent
from app.services.period import period_bounds, prev_period


def _to_local(dt: datetime) -> datetime:
    """Normalkan ke zona lokal. Datetime naif dianggap UTC (kasus SQLite)."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(LOCAL_TZ)


@dataclass
class CategoryTotal:
    name: str
    total: int


@dataclass
class PeriodSummary:
    total_expense: int = 0
    total_income: int = 0
    per_category: list[CategoryTotal] = field(default_factory=list)  # expense, desc
    count: int = 0


def period_summary(
    db: Session, start: datetime, end: datetime, user_id: int
) -> PeriodSummary:
    window = (
        Transaction.user_id == user_id,
        Transaction.occurred_at >= start,
        Transaction.occurred_at <= end,
    )

    totals = db.execute(
        select(Transaction.type, func.coalesce(func.sum(Transaction.amount), 0))
        .where(*window)
        .group_by(Transaction.type)
    ).all()
    summary = PeriodSummary()
    for ttype, total in totals:
        if ttype == "income":
            summary.total_income = int(total)
        elif ttype == "expense":
            summary.total_expense = int(total)

    summary.count = db.scalar(
        select(func.count()).select_from(Transaction).where(*window)
    ) or 0

    rows = db.execute(
        select(Category.name, func.sum(Transaction.amount))
        .join(Category, Category.id == Transaction.category_id)
        .where(*window, Transaction.type == "expense")
        .group_by(Category.name)
        .order_by(func.sum(Transaction.amount).desc())
    ).all()
    summary.per_category = [CategoryTotal(name=n, total=int(t)) for n, t in rows]
    return summary


# The functions below take (period, day): the period label and the user's cycle start
# day (D-32), so every one of them uses the same window as the budget. `period_summary`
# above takes plain bounds because /hariini and /minggu use it for days too.


@dataclass
class SpendingComparison:
    month: str
    prev_month: str
    start: date
    end: date
    prev_start: date
    prev_end: date
    total_expense: int
    prev_total_expense: int
    pct: int | None  # whole percent, rounded down; None bila bulan lalu Rp0 (tak bisa dibandingkan)
    up: bool
    driver_category: str | None  # kategori pendorong perubahan
    driver_delta: int | None  # selisih kategori itu (bertanda)


def spending_comparison(db: Session, period: str, day: int, user_id: int) -> SpendingComparison:
    """Bandingkan pengeluaran siklus `period` vs siklus sebelumnya, plus kategori
    pendorong perubahan (pergerakan terbesar searah dengan perubahan total)."""
    previous = prev_period(period)
    start, end = period_bounds(period, day)
    prev_start, prev_end = period_bounds(previous, day)
    cur = period_summary(db, start, end, user_id)
    prev = period_summary(db, prev_start, prev_end, user_id)

    cur_map = {c.name: c.total for c in cur.per_category}
    prev_map = {c.name: c.total for c in prev.per_category}
    up = cur.total_expense >= prev.total_expense
    deltas = {
        n: cur_map.get(n, 0) - prev_map.get(n, 0)
        for n in set(cur_map) | set(prev_map)
    }
    candidates = [(n, d) for n, d in deltas.items() if (d > 0 if up else d < 0)]
    driver_category, driver_delta = (
        max(candidates, key=lambda kv: abs(kv[1])) if candidates else (None, None)
    )

    pct = None
    if prev.total_expense > 0:
        pct = percent(cur.total_expense - prev.total_expense, prev.total_expense)

    return SpendingComparison(
        month=period,
        prev_month=previous,
        start=start.date(),
        end=end.date(),
        prev_start=prev_start.date(),
        prev_end=prev_end.date(),
        total_expense=cur.total_expense,
        prev_total_expense=prev.total_expense,
        pct=pct,
        up=up,
        driver_category=driver_category,
        driver_delta=driver_delta,
    )


@dataclass
class MonthPoint:
    month: str  # YYYY-MM label of the cycle
    start: date
    end: date
    expense: int
    income: int


def monthly_trend(
    db: Session, months: int, period: str, day: int, user_id: int
) -> list[MonthPoint]:
    """Trend of `months` cycles ending at the cycle `period` (oldest first)."""
    labels = [period]
    for _ in range(months - 1):
        labels.append(prev_period(labels[-1]))
    labels.reverse()

    points: list[MonthPoint] = []
    for label in labels:
        start, end = period_bounds(label, day)
        rows = db.execute(
            select(Transaction.type, func.coalesce(func.sum(Transaction.amount), 0))
            .where(
                Transaction.user_id == user_id,
                Transaction.occurred_at >= start,
                Transaction.occurred_at <= end,
            )
            .group_by(Transaction.type)
        ).all()
        totals = {t: int(v) for t, v in rows}
        points.append(
            MonthPoint(
                month=label,
                start=start.date(),
                end=end.date(),
                expense=totals.get("expense", 0),
                income=totals.get("income", 0),
            )
        )
    return points


@dataclass
class DayTotal:
    date: date
    total: int


def daily_expense(db: Session, period: str, day: int, user_id: int) -> list[DayTotal]:
    """Expense per local date for every day of the cycle, in order (heatmap).

    A cycle can cross two calendar months, so the entries carry real dates.
    """
    start, end = period_bounds(period, day)
    rows = db.execute(
        select(Transaction.occurred_at, Transaction.amount).where(
            Transaction.user_id == user_id,
            Transaction.type == "expense",
            Transaction.occurred_at >= start,
            Transaction.occurred_at <= end,
        )
    ).all()
    by_date: dict[date, int] = {}
    for occurred_at, amount in rows:
        d = _to_local(occurred_at).date()
        by_date[d] = by_date.get(d, 0) + int(amount)
    n_days = (end.date() - start.date()).days + 1
    days = (start.date() + timedelta(days=i) for i in range(n_days))
    return [DayTotal(date=d, total=by_date.get(d, 0)) for d in days]


@dataclass
class MerchantStat:
    merchant: str
    total: int
    count: int


def top_merchants(
    db: Session, period: str, day: int, user_id: int, limit: int = 8
) -> list[MerchantStat]:
    """Merchant terbanyak dari transaksi yang punya struk (data OCR)."""
    start, end = period_bounds(period, day)
    rows = db.execute(
        select(
            Receipt.merchant,
            func.sum(Transaction.amount),
            func.count(Transaction.id),
        )
        .join(Receipt, Receipt.id == Transaction.receipt_id)
        .where(
            Transaction.user_id == user_id,
            Transaction.type == "expense",
            Transaction.occurred_at >= start,
            Transaction.occurred_at <= end,
            Receipt.merchant.is_not(None),
        )
        .group_by(Receipt.merchant)
        .order_by(func.sum(Transaction.amount).desc())
        .limit(limit)
    ).all()
    return [MerchantStat(merchant=m, total=int(t), count=int(c)) for m, t, c in rows]
