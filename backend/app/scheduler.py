"""Scheduler in-process (APScheduler): recurring tx, digest harian, alert budget, review.

Satu job harian pada `digest_hour` (waktu lokal). Recurring dijalankan sekali untuk
semua user; digest/alert/review digabung menjadi 1 pesan pagi yang rapi per user
agar tidak mengirim banyak bubble terpisah di jam 08:00.
"""

import logging
from datetime import date, timezone

from apscheduler.schedulers.background import BackgroundScheduler
from sqlalchemy import select

from app.bot.telegram_client import TelegramClient
from app.core.clock import now_local
from app.core.config import settings
from app.core.database import SessionLocal
from app.models import Transaction, User
from app.services.alerts import check_budget_alerts
from app.services.budget import cycle_start_day
from app.services.digest import (
    build_daily_digest,
    build_period_review,
    build_weekly_insight,
)
from app.services.money import month_label
from app.services.notifications import notify
from app.services.period import prev_period
from app.services.recurring import run_due_recurring

log = logging.getLogger("scheduler")


def due_period_review(today: date, cycle_day: int) -> str | None:
    """Label periode yang baru berakhir bila hari ini adalah awal siklus baru.

    Siklus dilabeli bulan tempat ia mulai; yang berakhir kemarin dimulai tepat
    sebulan lalu di tanggal `cycle_day`. None bila hari ini bukan awal siklus.
    Untuk cycle_day=1 ini identik dengan "review tiap tanggal 1".
    """
    if today.day != cycle_day:
        return None
    return prev_period(f"{today.year:04d}-{today.month:02d}")


def _send(chat_id: str, messages: list[str]) -> None:
    if not (chat_id and settings.telegram_bot_token):
        return
    tg = TelegramClient()
    for msg in messages:
        if msg:
            try:
                tg.send_message(chat_id, msg)
            except Exception:
                log.exception("gagal kirim pesan scheduler")


def daily_job() -> None:
    now = now_local()
    with SessionLocal() as db:
        # recurring untuk semua user sekaligus (tiap tx mewarisi user_id-nya)
        created_recurring: list[Transaction] = []
        try:
            run_due_recurring(db, now.date(), created_out=created_recurring)
        except Exception:
            log.exception("recurring gagal")

        rec_by_user: dict[int, list[Transaction]] = {}
        for tx in created_recurring:
            rec_by_user.setdefault(tx.user_id, []).append(tx)

        # Alerts, weekly insight and period close run for all users (recorded under the
        # in-app bell); Telegram messages are combined into a single clean morning bubble.
        for user in db.scalars(select(User)).all():
            sections: list[str] = []
            if user.telegram_chat_id:
                try:
                    digest = build_daily_digest(
                        db, now, user.id, recurring_today=rec_by_user.get(user.id)
                    )
                    if digest:
                        sections.append(digest)
                except Exception:
                    log.exception("digest gagal untuk user %s", user.id)
            try:
                alerts = check_budget_alerts(db, user.id)
                if alerts:
                    sections.append("\n".join(alerts))
            except Exception:
                log.exception("alert budget gagal untuk user %s", user.id)
            if now.weekday() == 0:  # Senin: rekap mingguan
                try:
                    sections.append(build_weekly_insight(db, now, user.id))
                    notify(db, user.id, "insight", "Ringkasan mingguan siap dilihat.", "/analitik/ringkasan")
                    db.commit()
                except Exception:
                    log.exception("insight mingguan gagal untuk user %s", user.id)
            review_period = due_period_review(now.date(), cycle_start_day(db, user.id))
            if review_period:
                try:
                    sections.append(build_period_review(db, review_period, user.id))
                    notify(
                        db,
                        user.id,
                        "close",
                        f"Periode {month_label(review_period)} selesai, yuk tutup buku.",
                        f"/rencana/tutup-buku?tutup={review_period}",
                    )
                    db.commit()
                except Exception:
                    log.exception("review periode gagal untuk user %s", user.id)
            if user.telegram_chat_id and sections:
                _send(user.telegram_chat_id, ["\n\n".join(sections)])


def build_scheduler() -> BackgroundScheduler:
    scheduler = BackgroundScheduler(timezone=timezone.utc)
    utc_hour = (settings.digest_hour - settings.tz_offset_hours) % 24
    scheduler.add_job(daily_job, "cron", hour=utc_hour, minute=0, id="daily")
    return scheduler
