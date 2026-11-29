from datetime import date, datetime, timezone
from sqlalchemy import BigInteger, Boolean, Date, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, UtcDateTime


class SavingGoal(Base):
    """Target nabung: target + terkumpul + tenggat opsional.

    Bila `account_id` di-set (akun tabungan), setiap kontribusi mencatat transfer
    uang riil dari akun sumber ke akun tabungan ini. Bila None → sekadar counter.
    """

    __tablename__ = "saving_goals"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(80))
    target_amount: Mapped[int] = mapped_column(BigInteger)
    saved_amount: Mapped[int] = mapped_column(BigInteger, default=0)
    target_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    account_id: Mapped[int | None] = mapped_column(
        ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True
    )
    kind: Mapped[str] = mapped_column(String(10), default="tabungan")  # tabungan | sisihan
    priority: Mapped[int] = mapped_column(Integer, default=2)  # 1 tinggi, 2 sedang, 3 rendah
    icon: Mapped[str | None] = mapped_column(String(16), nullable=True)
    reserve_in_safe: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=lambda: datetime.now(timezone.utc)
    )


class GoalDeposit(Base):
    """One deposit (+) or withdrawal (-) on a goal: the history and the pace come from here."""

    __tablename__ = "goal_deposits"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    goal_id: Mapped[int] = mapped_column(ForeignKey("saving_goals.id", ondelete="CASCADE"))
    amount: Mapped[int] = mapped_column(BigInteger)  # signed whole rupiah
    occurred_at: Mapped[datetime] = mapped_column(UtcDateTime)
    # no FK: the history outlives a deleted transfer
    transaction_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=lambda: datetime.now(timezone.utc)
    )

    __table_args__ = (Index("ix_goal_deposits_user_goal", "user_id", "goal_id"),)
