from typing import Annotated

from fastapi import Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models import User
from app.services.period import PERIOD_PATTERN
from app.services.sessions import user_for_token

SESSION_COOKIE = "tomo_session"

# A `YYYY-MM` period label in the query string (D-32). A bad one is a 422 from FastAPI.
PeriodQuery = Annotated[str | None, Query(pattern=PERIOD_PATTERN)]

_credentials_error = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Kredensial tidak valid",
)


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        raise _credentials_error
    user = user_for_token(db, token)
    if user is None:
        raise _credentials_error
    return user


def get_admin_user(current_user: User = Depends(get_current_user)) -> User:
    """Batasi endpoint ke admin (kelola user)."""
    if not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hanya admin yang boleh mengakses ini",
        )
    return current_user
