from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.services.money import MAX_AMOUNT, Amount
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
    reserved_goals: int = 0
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
    reserved_goals: int = 0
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


# --- the plan (M18) ---------------------------------------------------------

# Zero is allowed here (unlike `Amount`): "expect no income this period" is a real plan.
ExpectedAmount = Annotated[int, Field(strict=True, ge=0, le=MAX_AMOUNT)]


class ExpectedIncomeSet(BaseModel):
    amount: ExpectedAmount | None  # required; null removes
    period: str | None = Field(default=None, pattern=PERIOD_PATTERN)  # null = the default


class WorkspaceRowOut(BaseModel):
    category_id: int
    name: str
    icon: str | None
    color: str | None = None
    usual: int
    previous: int
    spent: int
    plan: int
    plan_source: Literal["override", "default", "none"]
    base: int | None  # the effective limit without rollover (override, else default)
    default: int | None  # the category default ("seterusnya"), even under an override
    rollover: bool
    rollover_amount: int
    left: int | None  # plan - spent; null when the category has no plan
    status: Literal["ok", "warn", "over", "none"]


class UnbudgetedOut(BaseModel):
    spent: int


class WorkspaceTotalOut(BaseModel):
    usual: int
    previous: int
    spent: int
    plan: int
    left: int


class PlanGoalOut(BaseModel):
    goal_id: int
    name: str
    kind: Literal["tabungan", "sisihan"]
    need: int  # what the goal asks of one period
    deposited: int  # net deposits recorded in the period


class IncomeWorkspaceRowOut(BaseModel):
    category_id: int
    name: str
    icon: str | None
    color: str | None = None
    received: int
    plan: int
    plan_source: Literal["override", "default", "none"]
    base: int | None
    default: int | None


class IncomeWorkspaceTotalOut(BaseModel):
    plan: int
    received: int


class WorkspaceOut(BaseModel):
    period: str
    label: str
    start: date
    end: date
    next_period: str
    expected_income: int
    expected_income_source: Literal["categories", "period", "default", "usual", "none"]
    total_plan: int
    goals_need: int
    goals: list[PlanGoalOut]
    unallocated: int
    safe_per_day: int | None
    usual_periods: int
    rows: list[WorkspaceRowOut]
    income_rows: list[IncomeWorkspaceRowOut] = []
    income_total: IncomeWorkspaceTotalOut = IncomeWorkspaceTotalOut(plan=0, received=0)
    unbudgeted: UnbudgetedOut
    total: WorkspaceTotalOut


class FillIn(BaseModel):
    period: str = Field(pattern=PERIOD_PATTERN)
    source: Literal["usual", "previous"]
    scope: Literal["forever", "period"]
    category_ids: list[int] | None = Field(default=None, min_length=1, max_length=200)


class FillOut(BaseModel):
    count: int
    period: str
