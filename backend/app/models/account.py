from sqlalchemy import BigInteger, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class Account(Base):
    __tablename__ = "accounts"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(60))
    type: Mapped[str] = mapped_column(String(20), default="cash")  # cash | bank | ewallet
    # whole rupiah (D-25); stored until D-26 replaces it with a computed value
    balance: Mapped[int] = mapped_column(BigInteger, default=0)
    # saldo awal sebelum transaksi apa pun — baseline untuk rekonsiliasi
    # (balance = opening_balance + Σ efek transaksi). NULL = belum di-baseline.
    opening_balance: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
