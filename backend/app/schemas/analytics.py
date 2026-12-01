from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel

CompareMode = Literal["prev", "avg3", "avg6", "last_year"]
TrendGranularity = Literal["day", "week", "month", "year"]
InsightKind = Literal["warning", "unusual", "rising", "bill", "good"]


class CategorySlice(BaseModel):
    category_id: int | None = None
    name: str
    total: int
    share_pct: int = 0
    baseline: int | None = None
    delta_pct: int | None = None


class SummaryOut(BaseModel):
    month: str
    start: date
    end: date
    total_expense: int
    total_income: int
    net: int = 0
    savings_rate: int | None = None
    count: int
    fixed_expense: int = 0
    flexible_expense: int = 0
    fixed_pct: int = 0
    flexible_pct: int = 0
    compare_mode: str = "avg3"
    baseline_periods: int = 0
    same_day_cutoff: int | None = None
    baseline_expense: int | None = None
    baseline_income: int | None = None
    baseline_net: int | None = None
    baseline_savings_rate: int | None = None
    expense_delta_pct: int | None = None
    income_delta_pct: int | None = None
    per_category: list[CategorySlice]
    income_per_category: list[CategorySlice] = []


class PeriodPoint(BaseModel):
    month: str
    label: str = ""
    start: date
    end: date


class TrendPoint(PeriodPoint):
    expense: int
    income: int


class TrendOut(BaseModel):
    points: list[TrendPoint]


class ComparisonOut(BaseModel):
    month: str
    prev_month: str
    start: date
    end: date
    prev_start: date
    prev_end: date
    total_expense: int
    prev_total_expense: int
    pct: int | None
    up: bool
    driver_category: str | None
    driver_delta: int | None


class HeatmapDay(BaseModel):
    date: date
    total: int
    level: int = 0


class HeatmapOut(BaseModel):
    month: str
    start: date
    end: date
    first_weekday: int
    reference_daily: int = 0
    reference_source: Literal["budget", "usual", "none"] = "none"
    thresholds: list[int] = [0, 0, 0]
    days: list[HeatmapDay]


class MerchantStatOut(BaseModel):
    merchant: str
    total: int
    count: int


class TopMerchantsOut(BaseModel):
    month: str
    start: date
    end: date
    merchants: list[MerchantStatOut]


class MatrixCellOut(BaseModel):
    month: str
    amount: int
    level: int


class MatrixRowOut(BaseModel):
    category_id: int | None
    name: str
    total: int
    cells: list[MatrixCellOut]


class CategoryMatrixOut(BaseModel):
    periods: list[PeriodPoint]
    periods_with_data: int
    thresholds: list[int]
    rows: list[MatrixRowOut]
    totals: list[dict[str, int | str]]


class CashflowPointOut(TrendPoint):
    net: int
    savings_rate: int | None
    net_worth: int


class CashflowOut(BaseModel):
    periods_with_data: int
    points: list[CashflowPointOut]


class UnusualTxOut(BaseModel):
    transaction_id: int
    occurred_at: datetime
    description: str | None
    category_id: int
    category_name: str
    account_name: str | None
    amount: int
    category_median: int
    ratio_tenths: int


class RisingCategoryOut(BaseModel):
    category_id: int
    name: str
    spent: int
    usual: int
    delta: int
    pct: int


class PatternsOut(BaseModel):
    month: str
    start: date
    end: date
    weekday: list[int]
    cycle_day: list[int]
    small: dict[str, int]
    unusual: list[UnusualTxOut]
    unusual_periods_used: int
    rising_categories: list[RisingCategoryOut]
    new_subscriptions: list[dict[str, int | str | None]]
    active_subscriptions_count: int


class YearMonthOut(TrendPoint):
    net: int
    season_note: str | None


class YearReportOut(BaseModel):
    year: int
    start: date
    end: date
    periods_with_data: int
    total_income: int
    total_expense: int
    net: int
    savings_rate: int | None
    busiest_period: dict[str, int | str] | None
    months: list[YearMonthOut]
    per_category: list[CategorySlice]


class InsightItemOut(BaseModel):
    kind: InsightKind
    text: str
    highlight: str
    target: str
    icon: str


class InsightsOut(BaseModel):
    period: str
    periods_used: int
    items: list[InsightItemOut]
