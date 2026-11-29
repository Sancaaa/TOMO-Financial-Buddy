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
from app.schemas.auth import LinkCodeOut, PasswordChange, SessionOut, UserOut
from app.services.transactions import default_account
from app.services.sessions import (
    SESSION_LIFETIME,
    create_session,
    list_sessions,
    revoke_session,
    revoke_user_sessions,
)

_LINK_CODE_TTL = timedelta(minutes=15)
# No 0/O/1/I/L: the code is read off a screen and typed by hand.
# 31 symbols ^ 10 is about 50 bits, enough with the per-chat attempt limit (S2).
LINK_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
LINK_CODE_LENGTH = 10

router = APIRouter(prefix="/auth", tags=["auth"])

# Rate-limit login sederhana (in-memory, per-proses): tahan brute force.
_LOGIN_MAX_FAILS = 5
_LOGIN_WINDOW_SECONDS = 300
# A second limit per client IP stops one address from trying many usernames (S6).
_LOGIN_MAX_FAILS_PER_IP = 20
_LOGIN_MAX_KEYS = 10_000  # bounds memory: a flood of random names cannot grow the dicts
_login_fails: dict[str, list[float]] = {}
_login_fails_ip: dict[str, list[float]] = {}


def _recent_fails(
    key: str, now: float, table: dict[str, list[float]] | None = None
) -> list[float]:
    table = _login_fails if table is None else table
    fails = [t for t in table.get(key, []) if now - t < _LOGIN_WINDOW_SECONDS]
    if fails:
        table[key] = fails
    else:
        table.pop(key, None)
    return fails


def _record_fail(table: dict[str, list[float]], key: str, now: float) -> None:
    if key not in table and len(table) >= _LOGIN_MAX_KEYS:
        del table[next(iter(table))]  # dicts keep insertion order: first = oldest key
    table.setdefault(key, []).append(now)


# Same attributes on set and delete, or the browser would treat them as two cookies.
# Secure stays on in development: browsers accept it on localhost.
_COOKIE_ATTRS = {"path": "/", "httponly": True, "secure": True, "samesite": "lax"}


@router.post("/login", status_code=status.HTTP_204_NO_CONTENT)
def login(
    request: Request,
    response: Response,
    form: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
) -> None:
    now = time.monotonic()
    # Behind the proxy uvicorn (--proxy-headers) already puts the real client here.
    ip = request.client.host if request.client else "unknown"
    if (
        len(_recent_fails(form.username, now)) >= _LOGIN_MAX_FAILS
        or len(_recent_fails(ip, now, _login_fails_ip)) >= _LOGIN_MAX_FAILS_PER_IP
    ):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Terlalu banyak percobaan gagal. Coba lagi beberapa menit.",
        )

    user = db.scalar(select(User).where(User.username == form.username))
    if user is None or not verify_password(form.password, user.password_hash):
        _record_fail(_login_fails, form.username, now)
        _record_fail(_login_fails_ip, ip, now)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Username atau password salah",
        )

    _login_fails.pop(form.username, None)  # reset saat sukses (the IP's count stays)
    token = create_session(db, user.id, request.headers.get("user-agent"))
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


@router.get("/sessions", response_model=list[SessionOut])
def get_sessions(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[SessionOut]:
    return [
        SessionOut(**s)
        for s in list_sessions(db, current_user.id, request.cookies[SESSION_COOKIE])
    ]


@router.post("/logout-all", status_code=status.HTTP_204_NO_CONTENT)
def logout_all_other_devices(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    """End every other session of the caller, keeping this device signed in (pages.md 3.8)."""
    revoke_user_sessions(db, current_user.id, keep_token=request.cookies[SESSION_COOKIE])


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
def me(
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> UserOut:
    # the resolved account (what quick add would use), not just the stored id
    account = default_account(db, current_user)
    return UserOut(
        id=current_user.id,
        username=current_user.username,
        is_admin=current_user.is_admin,
        telegram_chat_id=current_user.telegram_chat_id,
        default_account_id=account.id if account else None,
    )


@router.post("/telegram/link-code", response_model=LinkCodeOut)
def create_link_code(
    current_user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> LinkCodeOut:
    """Buat kode sekali-pakai; user kirim `/link <kode>` ke bot untuk menautkan chat."""
    code = "".join(secrets.choice(LINK_CODE_ALPHABET) for _ in range(LINK_CODE_LENGTH))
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
