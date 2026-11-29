from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import PeriodQuery, get_current_user
from app.api.transactions import _assert_owned
from app.core.database import get_db
from app.models import Category, User
from app.schemas.budget import (
    AlertsOut,
    BudgetOverviewOut,
    BudgetSet,
    CategoryBudgetOut,
    CycleOut,
    CycleSet,
    ExpectedIncomeSet,
    FillIn,
    FillOut,
    SafeToSpendOut,
    WorkspaceOut,
)
from app.services.alerts import preview_budget_alerts
from app.services.budget import (
    overview,
    resolve_period,
    set_budget,
    set_cycle_start_day,
)
from app.services.period import period_bounds
from app.services.planning import fill_budgets, set_expected_income, workspace

router = APIRouter(
    prefix="/budgets", tags=["budgets"], dependencies=[Depends(get_current_user)]
)


def _to_overview_out(ov) -> BudgetOverviewOut:
    return BudgetOverviewOut(
        period=ov.period,
        total_budget=ov.total_budget,
        total_budget_explicit=ov.total_budget_explicit,
        total_spent=ov.total_spent,
        total_remaining=ov.total_remaining,
        safe_to_spend=ov.safe_to_spend,
        days_left=ov.days_left,
        day_today=ov.day_today,
        days_in_month=ov.days_in_month,
        exhaust_day=ov.exhaust_day,
        unbudgeted_spent=ov.unbudgeted_spent,
        reserved_recurring=ov.reserved_recurring,
        reserved_goals=ov.reserved_goals,
        avg_daily_spend=ov.avg_daily_spend,
        projected_month_total=ov.projected_month_total,
        categories=[CategoryBudgetOut(**vars(c)) for c in ov.categories],
    )


@router.get("", response_model=BudgetOverviewOut)
def get_budgets(
    period: PeriodQuery = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> BudgetOverviewOut:
    return _to_overview_out(overview(db, user.id, period))


@router.get("/safe-to-spend", response_model=SafeToSpendOut)
def get_safe_to_spend(
    period: PeriodQuery = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> SafeToSpendOut:
    ov = overview(db, user.id, period)
    return SafeToSpendOut(
        period=ov.period,
        total_budget=ov.total_budget,
        total_spent=ov.total_spent,
        safe_to_spend=ov.safe_to_spend,
        days_left=ov.days_left,
        exhaust_day=ov.exhaust_day,
        reserved_recurring=ov.reserved_recurring,
        reserved_goals=ov.reserved_goals,
        projected_month_total=ov.projected_month_total,
    )


@router.get("/alerts", response_model=AlertsOut)
def get_alerts(
    period: PeriodQuery = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> AlertsOut:
    """Status ambang budget saat ini untuk banner web (read-only, tanpa dedup)."""
    return AlertsOut(alerts=preview_budget_alerts(db, user.id, period))


@router.put("", status_code=status.HTTP_204_NO_CONTENT)
def put_budget(
    payload: BudgetSet,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    # rejected in both branches: with `period` a foreign id would be stored as a row
    _assert_owned(db, Category, payload.category_id, user.id, "Kategori")
    set_budget(db, payload.category_id, payload.amount, user.id, payload.period)


@router.get("/cycle", response_model=CycleOut)
def get_cycle(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> CycleOut:
    period, day = resolve_period(db, user.id, None)
    start, end = period_bounds(period, day)
    return CycleOut(
        cycle_start_day=day, current_period=period, start=start.date(), end=end.date()
    )


@router.put("/cycle", status_code=status.HTTP_204_NO_CONTENT)
def put_cycle(
    payload: CycleSet,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    set_cycle_start_day(db, user.id, payload.cycle_start_day)


@router.get("/workspace", response_model=WorkspaceOut)
def get_workspace(
    period: PeriodQuery = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """The plan table (pages.md 6.1). Any period may be read; the web offers this or next."""
    return workspace(db, user, period)


@router.put("/expected-income", status_code=status.HTTP_204_NO_CONTENT)
def put_expected_income(
    payload: ExpectedIncomeSet,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    set_expected_income(db, user, payload.amount, payload.period)


@router.post("/fill", response_model=FillOut)
def post_fill(
    payload: FillIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> FillOut:
    """"Isi dari rata-rata" / "Salin dari periode lalu"; all or nothing."""
    try:
        count = fill_budgets(
            db, user, payload.period, payload.source, payload.scope, payload.category_ids
        )
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc))
    return FillOut(count=count, period=payload.period)
