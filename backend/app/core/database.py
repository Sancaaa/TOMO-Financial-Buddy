from collections.abc import Generator
from datetime import datetime, timezone

from sqlalchemy import DateTime, create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.types import TypeDecorator

from app.core.config import settings

# check_same_thread=False: the TestClient and FastAPI run sync endpoints in a
# threadpool, so one connection can be used from another thread than it was made in.
engine = create_engine(
    settings.database_url, connect_args={"check_same_thread": False}, future=True
)


@event.listens_for(engine, "connect")
def _sqlite_pragmas(dbapi_connection, _record) -> None:
    """Per-connection settings (D-28); SQLite forgets them when a connection closes."""
    cur = dbapi_connection.cursor()
    cur.execute("PRAGMA journal_mode=WAL")  # readers do not block the one writer
    cur.execute("PRAGMA foreign_keys=ON")  # off by default in SQLite; ON DELETE needs it
    cur.execute("PRAGMA busy_timeout=5000")  # wait up to 5 s for the write lock, not fail
    cur.close()


SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)


class Base(DeclarativeBase):
    pass


class UtcDateTime(TypeDecorator):
    """DateTime stored as UTC and returned timezone-aware.

    SQLite has no timezone-aware type: the stock DateTime would store the wall
    clock of whatever zone the value came in (WIB or UTC) and return it naive,
    so day boundaries and `occurred_at.astimezone(...)` would shift by hours.
    Normalising to UTC both ways keeps comparisons and display correct.
    """

    impl = DateTime
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:  # naive values are taken as UTC, like summary._to_local
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)

    def process_result_value(self, value: datetime | None, dialect) -> datetime | None:
        return None if value is None else value.replace(tzinfo=timezone.utc)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
