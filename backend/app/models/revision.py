from datetime import datetime, timezone

from sqlalchemy import JSON, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, UtcDateTime


class TransactionRevision(Base):
    """The old version of a transaction, kept when it is edited or deleted (D-27).

    Append-only. The CHECK on `action` and the index on (user_id, transaction_id)
    live in migration 0003.
    """

    __tablename__ = "transaction_revisions"

    id: Mapped[int] = mapped_column(primary_key=True)
    # No FK: after a delete the transaction is gone, the revision must stay.
    transaction_id: Mapped[int] = mapped_column()
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    action: Mapped[str] = mapped_column(String(10))  # update | delete
    old_row: Mapped[dict] = mapped_column(JSON)
    changed_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=lambda: datetime.now(timezone.utc)
    )
    source: Mapped[str] = mapped_column(String(20))  # web | telegram
