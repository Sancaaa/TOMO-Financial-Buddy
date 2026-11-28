"""Keep the old version of a transaction before it is edited or deleted (D-27)."""

from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.models import Transaction, TransactionRevision


def record_revision(db: Session, tx: Transaction, action: str, source: str) -> None:
    """Add a revision holding `tx` as it is NOW; the caller changes `tx` afterwards.

    Call this before the change, and do not commit here: the revision joins the
    caller's transaction, so it is saved together with the change or not at all.
    `action` is 'update' or 'delete'; `source` is who changes it, 'web' or 'telegram'.
    """
    old_row = {}
    # Walk the table's columns instead of listing them, so a column added by a
    # later migration is kept without anyone remembering to edit this function.
    for column in Transaction.__table__.columns:
        value = getattr(tx, column.name)
        if isinstance(value, datetime):
            # JSON has no datetime; UTC ISO text, like the API shows (D-36). Always
            # six decimals so the text is a fixed 32 characters: the restore SQL in
            # docs/deploy.md can then cut it into the format SQLite stores.
            value = value.astimezone(timezone.utc).isoformat(timespec="microseconds")
        old_row[column.name] = value
    db.add(
        TransactionRevision(
            transaction_id=tx.id,
            user_id=tx.user_id,
            action=action,
            old_row=old_row,
            source=source,
        )
    )
