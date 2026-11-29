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


app = FastAPI(
    title="TOMO API",
    version="0.6.0",
    description="Backend TOMO (友) — finance tracker: auth, transaksi, transfer, kategori, akun, analitik, budgeting (+rollover), saving goals, otomasi, bot Telegram, OCR struk, web PWA.",
    lifespan=lifespan,
)

_STATE_CHANGING = {"POST", "PUT", "PATCH", "DELETE"}


@app.middleware("http")
async def check_origin(request: Request, call_next):
    """Origin check (D-30). The session lives in a cookie, which a browser sends
    along with requests started by other sites (CSRF). A browser always sends
    Origin on POST/PUT/PATCH/DELETE, so a missing or foreign one is refused here,
    before any endpoint runs. The Telegram webhook is not sent by a browser; it is
    authenticated by its secret header instead.
    """
    if (
        request.method in _STATE_CHANGING
        and request.url.path != "/telegram/webhook"
        and not origin_allowed(request.headers.get("origin"), settings.public_origin)
    ):
        return JSONResponse(
            status_code=403,
            content={"detail": "Permintaan ditolak: asal permintaan tidak dikenal."},
        )
    return await call_next(request)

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
