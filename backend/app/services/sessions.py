"""Login sessions (D-30, D-39): a random token in a cookie, its hash in the database."""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models import User, UserSession

# Fixed, not extended by use: a stolen cookie stops working on a known date.
SESSION_LIFETIME = timedelta(days=30)


def _hash(token: str) -> str:
    # A fast hash is enough: the token is 256 random bits, so it cannot be guessed
    # or brute-forced the way a password can (no need for bcrypt here).
    return hashlib.sha256(token.encode()).hexdigest()


def create_session(db: Session, user_id: int, user_agent: str | None = None) -> str:
    """Start a session and return the raw token (the only time it exists in full)."""
    now = datetime.now(timezone.utc)
    # Cheap housekeeping: expired rows are useless, and login is a rare event.
    db.execute(
        delete(UserSession).where(
            UserSession.user_id == user_id, UserSession.expires_at <= now
        )
    )
    token = secrets.token_urlsafe(32)
    db.add(
        UserSession(
            token_hash=_hash(token),
            user_id=user_id,
            created_at=now,
            expires_at=now + SESSION_LIFETIME,
            user_agent=(user_agent or "").strip()[:200] or None,
        )
    )
    db.commit()
    return token


def list_sessions(db: Session, user_id: int, current_token: str) -> list[dict]:
    """Active sessions of `user_id`, newest first; never exposes the token hash."""
    now = datetime.now(timezone.utc)
    cur_hash = _hash(current_token)
    rows = db.scalars(
        select(UserSession)
        .where(UserSession.user_id == user_id, UserSession.expires_at > now)
        .order_by(UserSession.created_at.desc())
    ).all()
    return [
        {
            "id": r.token_hash[:12],
            "created_at": r.created_at,
            "expires_at": r.expires_at,
            "user_agent": r.user_agent,
            "current": r.token_hash == cur_hash,
        }
        for r in rows
    ]


def user_for_token(db: Session, token: str) -> User | None:
    row = db.get(UserSession, _hash(token))
    if row is None:
        return None
    if row.expires_at <= datetime.now(timezone.utc):
        db.delete(row)
        db.commit()
        return None
    return db.get(User, row.user_id)


def revoke_session(db: Session, token: str) -> None:
    db.execute(delete(UserSession).where(UserSession.token_hash == _hash(token)))
    db.commit()


def revoke_user_sessions(
    db: Session, user_id: int, keep_token: str | None = None
) -> None:
    """Log a user out everywhere, optionally keeping the session of `keep_token`."""
    stmt = delete(UserSession).where(UserSession.user_id == user_id)
    if keep_token is not None:
        stmt = stmt.where(UserSession.token_hash != _hash(keep_token))
    db.execute(stmt)
    db.commit()
