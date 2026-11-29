import secrets
import time
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import SESSION_COOKIE, get_current_user
from app.core.clock import now_local
from app.core.database import get_db
from app.core.security import hash_password, verify_password
from app.models import User
from app.schemas.auth import LinkCodeOut, PasswordChange, UserOut
from app.services.sessions import (
    SESSION_LIFETIME,
    create_session,
    revoke_session,
    revoke_user_sessions,
)

_LINK_CODE_TTL = timedelta(minutes=15)

router = APIRouter(prefix="/auth", tags=["auth"])

# Rate-limit login sederhana (in-memory, per-proses): tahan brute force.
_LOGIN_MAX_FAILS = 5
_LOGIN_WINDOW_SECONDS = 300
_login_fails: dict[str, list[float]] = {}


def _recent_fails(username: str, now: float) -> list[float]:
    fails = [t for t in _login_fails.get(username, []) if now - t < _LOGIN_WINDOW_SECONDS]
    if fails:
        _login_fails[username] = fails
    else:
        _login_fails.pop(username, None)
    return fails


# Same attributes on set and delete, or the browser would treat them as two cookies.
# Secure stays on in development: browsers accept it on localhost.
_COOKIE_ATTRS = {"path": "/", "httponly": True, "secure": True, "samesite": "lax"}


@router.post("/login", status_code=status.HTTP_204_NO_CONTENT)
def login(
    response: Response,
    form: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
) -> None:
    now = time.monotonic()
    if len(_recent_fails(form.username, now)) >= _LOGIN_MAX_FAILS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Terlalu banyak percobaan gagal. Coba lagi beberapa menit.",
        )

    user = db.scalar(select(User).where(User.username == form.username))
    if user is None or not verify_password(form.password, user.password_hash):
        _login_fails.setdefault(form.username, []).append(now)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Username atau password salah",
        )

    _login_fails.pop(form.username, None)  # reset saat sukses
    token = create_session(db, user.id)
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=int(SESSION_LIFETIME.total_seconds()),
        **_COOKIE_ATTRS,
    )


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    # get_current_user already proved the cookie holds a valid session.
    revoke_session(db, request.cookies[SESSION_COOKIE])
    response.delete_cookie(SESSION_COOKIE, **_COOKIE_ATTRS)


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    request: Request,
    payload: PasswordChange,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    if not verify_password(payload.old_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password lama salah",
        )
    current_user.password_hash = hash_password(payload.new_password)
    db.commit()
    # Other devices are logged out (a stolen session ends here); this one stays.
    revoke_user_sessions(
        db, current_user.id, keep_token=request.cookies[SESSION_COOKIE]
    )


@router.get("/me", response_model=UserOut)
def me(current_user: User = Depends(get_current_user)) -> User:
    return current_user


@router.post("/telegram/link-code", response_model=LinkCodeOut)
def create_link_code(
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> LinkCodeOut:
    """Buat kode sekali-pakai; user kirim `/link <kode>` ke bot untuk menautkan chat."""
    code = secrets.token_hex(3).upper()  # 6 karakter, mudah diketik
    expires = now_local() + _LINK_CODE_TTL
    s = dict(current_user.settings or {})
    s["link_code"] = code
    s["link_expires"] = expires.isoformat()
    current_user.settings = s
    db.commit()
    return LinkCodeOut(code=code, expires_at=expires.isoformat())


@router.post("/telegram/unlink", status_code=status.HTTP_204_NO_CONTENT)
def unlink_telegram(
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> None:
    current_user.telegram_chat_id = None
    db.commit()
