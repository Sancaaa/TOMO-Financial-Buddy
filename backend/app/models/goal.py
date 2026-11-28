from datetime import date, datetime, timezone
from sqlalchemy import BigInteger, Date, ForeignKey, String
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
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=lambda: datetime.now(timezone.utc)
    )
