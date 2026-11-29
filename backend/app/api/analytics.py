from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import PeriodQuery, get_current_user
from app.core.database import get_db
from app.models import User
from app.schemas.analytics import (
    CashflowOut, CategoryMatrixOut, CompareMode, ComparisonOut, HeatmapOut,
    InsightsOut, PatternsOut, SummaryOut, TopMerchantsOut, TrendGranularity,
    TrendOut, YearReportOut,
)
from app.services.analytics import (
    DEFAULT_SMALL, cashflow_report, category_matrix, heatmap_report, patterns_report,
    summary_report, top_merchants_report, trend_series, year_report,
)
from app.services.budget import resolve_period
from app.services.insights import build_insights
from app.services.money import MAX_AMOUNT
from app.services.summary import spending_comparison

router = APIRouter(prefix="/analytics", tags=["analytics"], dependencies=[Depends(get_current_user)])
AccountIdsQuery = Annotated[list[int] | None, Query(max_length=50)]
FromQuery = Annotated[date | None, Query(alias="from")]
ToQuery = Annotated[date | None, Query(alias="to")]


def _run(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc))


@router.get("/summary", response_model=SummaryOut)
def summary(
    month: PeriodQuery = None, date_from: FromQuery = None, date_to: ToQuery = None,
    account_id: AccountIdsQuery = None, compare: CompareMode = "avg3",
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
) -> SummaryOut:
    return SummaryOut(**_run(summary_report, db, user.id, month, date_from, date_to, account_id, compare))


@router.get("/trend", response_model=TrendOut)
def trend(
    months: int = Query(6, ge=1, le=24), month: PeriodQuery = None, by: TrendGranularity = "month",
    date_from: FromQuery = None, date_to: ToQuery = None, account_id: AccountIdsQuery = None,
    category_id: int | None = None, db: Session = Depends(get_db), user: User = Depends(get_current_user),
) -> TrendOut:
    return TrendOut(points=_run(trend_series, db, user.id, by, months, month, date_from, date_to, account_id, category_id))


@router.get("/comparison", response_model=ComparisonOut)
def comparison(month: PeriodQuery = None, db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> ComparisonOut:
    period, day = resolve_period(db, user.id, month)
    return ComparisonOut(**spending_comparison(db, period, day, user.id).__dict__)


@router.get("/heatmap", response_model=HeatmapOut)
def heatmap(
    month: PeriodQuery = None, date_from: FromQuery = None, date_to: ToQuery = None,
    account_id: AccountIdsQuery = None, db: Session = Depends(get_db), user: User = Depends(get_current_user),
) -> HeatmapOut:
    return HeatmapOut(**_run(heatmap_report, db, user.id, month, date_from, date_to, account_id))


@router.get("/top-merchants", response_model=TopMerchantsOut)
def top_merchants_endpoint(
    month: PeriodQuery = None, date_from: FromQuery = None, date_to: ToQuery = None,
    account_id: AccountIdsQuery = None, db: Session = Depends(get_db), user: User = Depends(get_current_user),
) -> TopMerchantsOut:
    return TopMerchantsOut(**_run(top_merchants_report, db, user.id, month, date_from, date_to, account_id))


@router.get("/category-matrix", response_model=CategoryMatrixOut)
def category_matrix_endpoint(
    periods: int = Query(12, ge=2, le=24), month: PeriodQuery = None, account_id: AccountIdsQuery = None,
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
) -> CategoryMatrixOut:
    return CategoryMatrixOut(**_run(category_matrix, db, user.id, periods, month, account_id))


@router.get("/cashflow", response_model=CashflowOut)
def cashflow_endpoint(
    periods: int = Query(12, ge=2, le=24), month: PeriodQuery = None, account_id: AccountIdsQuery = None,
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
) -> CashflowOut:
    return CashflowOut(**_run(cashflow_report, db, user.id, periods, month, account_id))


@router.get("/patterns", response_model=PatternsOut)
def patterns_endpoint(
    month: PeriodQuery = None, date_from: FromQuery = None, date_to: ToQuery = None,
    account_id: AccountIdsQuery = None, small: int = Query(DEFAULT_SMALL, ge=1, le=MAX_AMOUNT),
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
) -> PatternsOut:
    return PatternsOut(**_run(patterns_report, db, user.id, month, date_from, date_to, account_id, small))


@router.get("/year", response_model=YearReportOut)
def year_endpoint(
    year: int | None = Query(default=None, ge=2000, le=2100), account_id: AccountIdsQuery = None,
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
) -> YearReportOut:
    return YearReportOut(**_run(year_report, db, user.id, year, account_id))


@router.get("/insights", response_model=InsightsOut)
def insights_endpoint(
    month: PeriodQuery = None, limit: int | None = Query(default=None, ge=1, le=20),
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
) -> InsightsOut:
    return InsightsOut(**_run(build_insights, db, user.id, month, limit))
