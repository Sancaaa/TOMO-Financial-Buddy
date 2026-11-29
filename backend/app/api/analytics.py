from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import PeriodQuery, get_current_user
from app.core.database import get_db
from app.models import User
from app.schemas.analytics import (
    CategorySlice,
    ComparisonOut,
    HeatmapDay,
    HeatmapOut,
    MerchantStatOut,
    SummaryOut,
    TopMerchantsOut,
    TrendOut,
    TrendPoint,
)
from app.services.budget import resolve_period
from app.services.period import period_bounds
from app.services.summary import (
    daily_expense,
    monthly_trend,
    period_summary,
    spending_comparison,
    top_merchants,
)

# Every `month` below is a budget-cycle label (D-32): the window comes from
# `period_bounds` with the caller's cycle day, never from the calendar.
router = APIRouter(
    prefix="/analytics", tags=["analytics"], dependencies=[Depends(get_current_user)]
)


@router.get("/summary", response_model=SummaryOut)
def summary(
    month: PeriodQuery = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> SummaryOut:
    period, day = resolve_period(db, user.id, month)
    start, end = period_bounds(period, day)
    s = period_summary(db, start, end, user.id)
    return SummaryOut(
        month=period,
        start=start.date(),
        end=end.date(),
        total_expense=s.total_expense,
        total_income=s.total_income,
        count=s.count,
        per_category=[CategorySlice(name=c.name, total=c.total) for c in s.per_category],
    )


@router.get("/trend", response_model=TrendOut)
def trend(
    months: int = Query(6, ge=1, le=24),
    month: PeriodQuery = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> TrendOut:
    # `month` anchors the trend: the last point is the cycle selected in the UI.
    period, day = resolve_period(db, user.id, month)
    points = monthly_trend(db, months, period, day, user.id)
    return TrendOut(
        points=[
            TrendPoint(
                month=p.month, start=p.start, end=p.end, expense=p.expense, income=p.income
            )
            for p in points
        ]
    )


@router.get("/comparison", response_model=ComparisonOut)
def comparison(
    month: PeriodQuery = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ComparisonOut:
    period, day = resolve_period(db, user.id, month)
    c = spending_comparison(db, period, day, user.id)
    return ComparisonOut(
        month=c.month,
        prev_month=c.prev_month,
        start=c.start,
        end=c.end,
        prev_start=c.prev_start,
        prev_end=c.prev_end,
        total_expense=c.total_expense,
        prev_total_expense=c.prev_total_expense,
        pct=c.pct,
        up=c.up,
        driver_category=c.driver_category,
        driver_delta=c.driver_delta,
    )


@router.get("/heatmap", response_model=HeatmapOut)
def heatmap(
    month: PeriodQuery = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> HeatmapOut:
    period, day = resolve_period(db, user.id, month)
    start, end = period_bounds(period, day)
    days = daily_expense(db, period, day, user.id)
    return HeatmapOut(
        month=period,
        start=start.date(),
        end=end.date(),
        first_weekday=start.weekday(),
        days=[HeatmapDay(date=d.date, total=d.total) for d in days],
    )


@router.get("/top-merchants", response_model=TopMerchantsOut)
def top_merchants_endpoint(
    month: PeriodQuery = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> TopMerchantsOut:
    period, day = resolve_period(db, user.id, month)
    start, end = period_bounds(period, day)
    merchants = top_merchants(db, period, day, user.id)
    return TopMerchantsOut(
        month=period,
        start=start.date(),
        end=end.date(),
        merchants=[
            MerchantStatOut(merchant=m.merchant, total=m.total, count=m.count)
            for m in merchants
        ],
    )
