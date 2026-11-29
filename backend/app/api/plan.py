from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import PeriodQuery, get_current_user
from app.core.database import get_db
from app.models import User
from app.schemas.plan import EmergencyOut, ForecastOut, PeriodCloseOut
from app.services.forecast import emergency_fund, forecast
from app.services.planning import period_close

router = APIRouter(
    prefix="/plan", tags=["plan"], dependencies=[Depends(get_current_user)]
)


@router.get("/close", response_model=PeriodCloseOut)
def get_close(
    period: PeriodQuery = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Plan vs actual of a finished period (default: the last one). A view, nothing stored."""
    try:
        return period_close(db, user, period)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc))


@router.get("/forecast", response_model=ForecastOut)
def get_forecast(
    days: Annotated[int, Query(ge=1, le=180)] = 90,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Daily saldo from tomorrow to +`days`, from the habits (not the budget). Always "perkiraan"."""
    return forecast(db, user.id, days)


@router.get("/emergency", response_model=EmergencyOut)
def get_emergency(
    db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> dict:
    """How many months of usual spending the saldo covers (tenths: 23 = 2,3 bulan)."""
    return emergency_fund(db, user.id)
