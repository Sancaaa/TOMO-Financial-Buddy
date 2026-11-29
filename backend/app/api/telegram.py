import logging
import secrets

from fastapi import APIRouter, Body, Depends, Header, Response, status
from sqlalchemy.orm import Session

from app.bot.dispatcher import handle_update
from app.bot.telegram_client import TelegramClient
from app.core.config import settings
from app.core.database import get_db

router = APIRouter(prefix="/telegram", tags=["telegram"])
log = logging.getLogger("telegram")


@router.post("/webhook")
def webhook(
    payload: dict = Body(...),
    db: Session = Depends(get_db),
    secret: str | None = Header(None, alias="X-Telegram-Bot-Api-Secret-Token"),
):
    # Fails closed: with no secret configured nobody can prove they are Telegram,
    # so every request is refused (S1). compare_digest avoids a timing leak.
    expected = settings.telegram_webhook_secret
    if not expected or secret is None or not secrets.compare_digest(
        secret.encode(), expected.encode()
    ):
        return Response(status_code=status.HTTP_403_FORBIDDEN)

    try:
        handle_update(payload, db, TelegramClient())
    except Exception:  # jangan sampai Telegram retry tanpa henti
        log.exception("gagal memproses update telegram")

    return {"ok": True}
