from datetime import datetime

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models import User
from app.services.notifications import list_notifications, mark_read

router = APIRouter(
    prefix="/notifications", tags=["notifications"], dependencies=[Depends(get_current_user)]
)


class NotificationOut(BaseModel):
    id: int
    kind: str
    title: str
    target: str | None
    read_at: datetime | None
    created_at: datetime

    model_config = {"from_attributes": True}


class NotificationListOut(BaseModel):
    unread: int
    items: list[NotificationOut]


class MarkReadIn(BaseModel):
    ids: list[int] | None = Field(default=None, max_length=200)


@router.get("", response_model=NotificationListOut)
def get_notifications(
    limit: int = Query(50, ge=1, le=100),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> NotificationListOut:
    return NotificationListOut(**list_notifications(db, user.id, limit))


@router.post("/read", status_code=status.HTTP_204_NO_CONTENT)
def read_notifications(
    payload: MarkReadIn = MarkReadIn(),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    mark_read(db, user.id, payload.ids)
