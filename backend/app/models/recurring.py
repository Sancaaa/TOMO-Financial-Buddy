from datetime import date, datetime, timezone
from sqlalchemy import BigInteger, Boolean, Date, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, UtcDateTime


class RecurringTx(Base):
    """Transaksi berulang bulanan (kos, langganan) yang dibuat otomatis scheduler."""

    __tablename__ = "recurring_txs"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    amount: Mapped[int] = mapped_column(BigInteger)  # whole rupiah
    type: Mapped[str] = mapped_column(String(10), default="expense")
    category_id: Mapped[int | None] = mapped_column(
        ForeignKey("categories.id", ondelete="SET NULL"), nullable=True
    )
    account_id: Mapped[int | None] = mapped_column(
        ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True
    )
    description: Mapped[str | None] = mapped_column(String(255), nullable=True)
    day_of_month: Mapped[int] = mapped_column(Integer, default=1)  # 1..28
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    next_run: Mapped[date] = mapped_column(Date, index=True)
    last_run: Mapped[date | None] = mapped_column(Date, nullable=True)
    # weekly | monthly | yearly | interval (0007, 0012)
    frequency: Mapped[str] = mapped_column(String(10), default="monthly")
    weekday: Mapped[int | None] = mapped_column(Integer, nullable=True)  # 0=Senin..6=Minggu
    month: Mapped[int | None] = mapped_column(Integer, nullable=True)  # 1..12
    interval_days: Mapped[int | None] = mapped_column(Integer, nullable=True)  # 1..365 for interval
    # an installment ends: after this many payments, or after this date
    ends_after: Mapped[int | None] = mapped_column(Integer, nullable=True)
    end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    runs_done: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=lambda: datetime.now(timezone.utc)
    )
