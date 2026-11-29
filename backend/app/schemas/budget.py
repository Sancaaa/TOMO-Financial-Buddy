from datetime import date

from pydantic import BaseModel, Field

from app.services.money import Amount
from app.services.period import PERIOD_PATTERN


class CategoryBudgetOut(BaseModel):
    category_id: int
    name: str
    budget: int
    spent: int
    remaining: int
    pct: int
    status: str
    exhaust_day: int | None = None


class BudgetOverviewOut(BaseModel):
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
    unbudgeted_spent: int
    reserved_recurring: int
    avg_daily_spend: int | None
    projected_month_total: int | None
    categories: list[CategoryBudgetOut]


class SafeToSpendOut(BaseModel):
    period: str
    total_budget: int | None
    total_spent: int
    safe_to_spend: int | None
    days_left: int
    exhaust_day: int | None
    reserved_recurring: int
    projected_month_total: int | None


class AlertsOut(BaseModel):
    alerts: list[str]


class CycleOut(BaseModel):
    cycle_start_day: int  # 1 = mengikuti bulan kalender
    current_period: str  # label of the cycle that holds today (D-40)
    start: date  # first and last day (local) of that cycle
    end: date


class CycleSet(BaseModel):
    cycle_start_day: int = Field(ge=1, le=28)


class BudgetSet(BaseModel):
    category_id: int | None = None  # None = budget total
    amount: Amount | None  # None = hapus
    period: str | None = Field(default=None, pattern=PERIOD_PATTERN)  # None = default berulang
