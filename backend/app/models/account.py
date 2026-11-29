from datetime import datetime

from sqlalchemy import BigInteger, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, UtcDateTime


class Account(Base):
    __tablename__ = "accounts"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(60))
    type: Mapped[str] = mapped_column(String(20), default="cash")  # cash | bank | ewallet
    # Starting balance in whole rupiah (D-25). The balance itself is never stored: it is
    # opening_balance + the effect of the transactions, see services/ledger.py (D-26).
    opening_balance: Mapped[int] = mapped_column(BigInteger, default=0)
    # None = active. Archived accounts keep their rows and their balance counts toward
    # the net worth, but pickers skip them and the default account is never one (M17).
    archived_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
