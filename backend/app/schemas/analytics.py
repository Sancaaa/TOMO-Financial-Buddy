from pydantic import BaseModel


class CategorySlice(BaseModel):
    name: str
    total: int


class SummaryOut(BaseModel):
    month: str
    total_expense: int
    total_income: int
    count: int
    per_category: list[CategorySlice]


class TrendPoint(BaseModel):
    month: str
    expense: int
    income: int


class TrendOut(BaseModel):
    points: list[TrendPoint]


class ComparisonOut(BaseModel):
    month: str
    prev_month: str
    total_expense: int
    prev_total_expense: int
    pct: int | None
    up: bool
    driver_category: str | None
    driver_delta: int | None


class HeatmapDay(BaseModel):
    day: int
    total: int


class HeatmapOut(BaseModel):
    month: str
    days_in_month: int
    first_weekday: int  # 0=Senin .. 6=Minggu (weekday tgl 1)
    days: list[HeatmapDay]


class MerchantStatOut(BaseModel):
    merchant: str
    total: int
    count: int


class TopMerchantsOut(BaseModel):
    month: str
    merchants: list[MerchantStatOut]
