from datetime import date
from typing import Literal

from pydantic import BaseModel

from app.schemas.analytics import InsightItemOut
from app.schemas.budget import PlanGoalOut


class CloseIncomeOut(BaseModel):
    expected: int
    expected_source: Literal["period", "default", "usual", "none"]
    actual: int


class ClosePlanActualOut(BaseModel):
    plan: int
    actual: int


class CloseRowOut(BaseModel):
    category_id: int
    name: str
    plan: int | None  # null: no limit in that period
    actual: int
    diff: int | None  # plan - actual; negative = over the plan; null without a plan


class PeriodCloseOut(BaseModel):
    period: str
    label: str
    start: date
    end: date
    income: CloseIncomeOut
    expense: ClosePlanActualOut
    rows: list[CloseRowOut]
    unbudgeted_actual: int
    goals: list[PlanGoalOut]
    highlights: list[InsightItemOut] = []


class ForecastEventOut(BaseModel):
    description: str | None
    amount: int
    type: Literal["expense", "income"]


class ForecastPointOut(BaseModel):
    date: date
    balance: int
    events: list[ForecastEventOut]


class PastPointOut(BaseModel):
    date: date
    balance: int


class ForecastOut(BaseModel):
    start_balance: int
    flexible_per_day: int
    periods_used: int
    has_recurring_income: bool
    past: list[PastPointOut]
    points: list[ForecastPointOut]
    first_below_zero: date | None
    next_income: date | None


class EmergencyOut(BaseModel):
    balance: int
    usual_monthly_expense: int
    periods_used: int
    months_tenths: int | None  # balance x 10 // usual expense; null when it cannot be told
