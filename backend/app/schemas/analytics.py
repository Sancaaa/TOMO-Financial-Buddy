from datetime import date

from pydantic import BaseModel

# `start` / `end` are local dates (YYYY-MM-DD) of the cycle behind a period label;
# `end` is the last day included (D-32, D-40). The web prints them instead of
# working the dates out itself.


class CategorySlice(BaseModel):
    name: str
    total: int


class SummaryOut(BaseModel):
    month: str
    start: date
    end: date
    total_expense: int
    total_income: int
    count: int
    per_category: list[CategorySlice]


class TrendPoint(BaseModel):
    month: str
    start: date
    end: date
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


class HeatmapOut(BaseModel):
    month: str
    start: date
    end: date
    first_weekday: int  # 0=Senin .. 6=Minggu (weekday of `start`)
    days: list[HeatmapDay]  # every day of the cycle, in order


class MerchantStatOut(BaseModel):
    merchant: str
    total: int
    count: int


class TopMerchantsOut(BaseModel):
    month: str
    start: date
    end: date
    merchants: list[MerchantStatOut]
