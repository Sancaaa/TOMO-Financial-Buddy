from datetime import datetime, timezone
from sqlalchemy import JSON, BigInteger, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, UtcDateTime


class Receipt(Base):
    __tablename__ = "receipts"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    file_path: Mapped[str] = mapped_column(Text)
    ocr_status: Mapped[str] = mapped_column(String(10), default="pending")  # done|failed|pending
    merchant: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # whole rupiah, 1..10^15; NULL when the OCR total was missing or out of bounds
    total: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    occurred_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, nullable=True
    )
    # hasil ekstraksi LLM apa adanya — bila salah, tak perlu foto ulang
    ocr_raw: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=lambda: datetime.now(timezone.utc)
    )
