import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.staticfiles import StaticFiles

from app.api import (
    accounts,
    admin,
    analytics,
    auth,
    budgets,
    categories,
    export,
    goals,
    notifications,
    plan,
    receipts,
    recurring,
    telegram,
    transactions,
)
from app.core.config import settings
from app.core.database import SessionLocal, engine
from app.core.migrate import run_migrations
from app.core.security import origin_allowed, verify_password
from app.models import User
from app.seed import seed

log = logging.getLogger("tomo.security")

_DEFAULT_PASSWORD = "changeme"


def _check_security(db: Session) -> None:
    """Peringatkan jika user pertama masih memakai password default 'changeme'."""
    user = db.scalar(select(User).order_by(User.id))
    if user is not None and verify_password(_DEFAULT_PASSWORD, user.password_hash):
        log.warning(
            "User '%s' masih memakai password default. Ganti via "
            "POST /auth/change-password.",
            user.username,
        )


class SPAStaticFiles(StaticFiles):
    """StaticFiles dengan fallback ke index.html (client-side routing PWA)."""

    async def get_response(self, path, scope):
        try:
            return await super().get_response(path, scope)
        except StarletteHTTPException as exc:
            if exc.status_code == 404:
                return await super().get_response("index.html", scope)
            raise


@asynccontextmanager
async def lifespan(app: FastAPI):
    run_migrations(engine)  # numbered SQL files (D-29); does nothing when up to date
    with SessionLocal() as db:
        seed(db)
        _check_security(db)
    if settings.telegram_bot_token and not settings.telegram_webhook_secret:
        # The webhook refuses every request in this state (S1); say why, once.
        log.warning(
            "TELEGRAM_BOT_TOKEN diisi tapi TELEGRAM_WEBHOOK_SECRET kosong: "
            "webhook Telegram menolak semua request (403)."
        )

    scheduler = None
    if settings.scheduler_enabled:
        from app.scheduler import build_scheduler

        scheduler = build_scheduler()
        scheduler.start()
    try:
        yield
    finally:
        if scheduler is not None:
            scheduler.shutdown(wait=False)


# Close /docs, /redoc and /openapi.json in production (when PUBLIC_ORIGIN is set, S10).
_IN_PROD = bool(settings.public_origin)
app = FastAPI(
    title="TOMO API",
    version="0.6.0",
    description="Backend TOMO (友) — finance tracker: auth, transaksi, transfer, kategori, akun, analitik, budgeting (+rollover), saving goals, otomasi, bot Telegram, OCR struk, web PWA.",
    lifespan=lifespan,
    docs_url=None if _IN_PROD else "/docs",
    redoc_url=None if _IN_PROD else "/redoc",
    openapi_url=None if _IN_PROD else "/openapi.json",
)

_STATE_CHANGING = {"POST", "PUT", "PATCH", "DELETE"}
_CSP = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
    "font-src 'self' https://fonts.gstatic.com; "
    "img-src 'self' data: blob:; "
    "connect-src 'self'; "
    "object-src 'none'; "
    "frame-ancestors 'none'; "
    "base-uri 'self'; "
    "form-action 'self'"
)


@app.middleware("http")
async def security_middleware(request: Request, call_next):
    """Origin check (D-30) + security headers including CSP (S5)."""
    if (
        request.method in _STATE_CHANGING
        and request.url.path != "/telegram/webhook"
        and not origin_allowed(request.headers.get("origin"), settings.public_origin)
    ):
        response = JSONResponse(
            status_code=403,
            content={"detail": "Permintaan ditolak: asal permintaan tidak dikenal."},
        )
    else:
        response = await call_next(request)

    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "same-origin"
    # Keep Swagger UI working in local dev; enforce strict CSP everywhere else.
    if _IN_PROD or request.url.path not in ("/docs", "/redoc", "/openapi.json"):
        response.headers["Content-Security-Policy"] = _CSP
    return response

app.include_router(auth.router)
app.include_router(transactions.router)
app.include_router(categories.router)
app.include_router(accounts.router)
app.include_router(receipts.router)
app.include_router(analytics.router)
app.include_router(budgets.router)
app.include_router(plan.router)
app.include_router(recurring.router)
app.include_router(goals.router)
app.include_router(notifications.router)
app.include_router(export.router)
app.include_router(telegram.router)
app.include_router(admin.router)


@app.get("/health", tags=["meta"])
def health() -> dict[str, str]:
    return {"status": "ok"}


# Sajikan web PWA (build Vite) bila STATIC_DIR di-set. Dipasang paling akhir agar
# rute API menang; sisanya jatuh ke index.html untuk routing sisi klien.
if settings.static_dir and os.path.isdir(settings.static_dir):
    app.mount(
        "/", SPAStaticFiles(directory=settings.static_dir, html=True), name="spa"
    )
