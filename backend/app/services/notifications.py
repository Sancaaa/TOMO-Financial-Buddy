"""In-app notifications (M20, pages.md 3.9): written where alerts and digests already run."""

from datetime import datetime, timezone

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.models import Notification


def notify(db: Session, user_id: int, kind: str, title: str, target: str | None = None) -> None:
    """Queue a notification on `db`; the caller commits."""
    db.add(Notification(user_id=user_id, kind=kind, title=title[:255], target=target))


def list_notifications(db: Session, user_id: int, limit: int = 50) -> dict:
    unread = db.scalar(
        select(func.count())
        .select_from(Notification)
        .where(Notification.user_id == user_id, Notification.read_at.is_(None))
    ) or 0
    items = list(
        db.scalars(
            select(Notification)
            .where(Notification.user_id == user_id)
            .order_by(Notification.created_at.desc(), Notification.id.desc())
            .limit(limit)
        ).all()
    )
    return {"unread": int(unread), "items": items}


def mark_read(db: Session, user_id: int, ids: list[int] | None = None) -> None:
    stmt = (
        update(Notification)
        .where(Notification.user_id == user_id, Notification.read_at.is_(None))
        .values(read_at=datetime.now(timezone.utc))
    )
    if ids is not None:
        if not ids:
            return
        stmt = stmt.where(Notification.id.in_(ids))
    db.execute(stmt)
    db.commit()
