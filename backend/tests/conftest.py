import os
import shutil
from pathlib import Path

import pytest

# Arahkan ke SQLite sementara SEBELUM app diimpor, plus kredensial user awal.
_DB_PATH = Path(__file__).parent / "_test.db"
os.environ["DATABASE_URL"] = f"sqlite:///{_DB_PATH.as_posix()}"
os.environ["INITIAL_USERNAME"] = "admin"
os.environ["INITIAL_PASSWORD"] = "admin123"
os.environ["JWT_SECRET"] = "test-secret"
os.environ["SCHEDULER_ENABLED"] = "false"
os.environ["TZ_OFFSET_HOURS"] = "7"
_RECEIPTS_DIR = Path(__file__).parent / "_receipts"
os.environ["RECEIPTS_DIR"] = str(_RECEIPTS_DIR)

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import select  # noqa: E402

from app.core.database import SessionLocal, engine  # noqa: E402
from app.core.migrate import run_migrations  # noqa: E402
from app.main import app  # noqa: E402
from app.models import User  # noqa: E402
from app.seed import seed  # noqa: E402


def _remove_db() -> None:
    engine.dispose()  # release connections so the file can be deleted (Windows)
    for suffix in ("", "-wal", "-shm"):  # WAL mode keeps two side files
        Path(f"{_DB_PATH}{suffix}").unlink(missing_ok=True)
    if _RECEIPTS_DIR.exists():
        shutil.rmtree(_RECEIPTS_DIR, ignore_errors=True)


@pytest.fixture(scope="session", autouse=True)
def _cleanup_db():
    _remove_db()
    yield
    _remove_db()


@pytest.fixture()
def fresh_db():
    """A new database file built by the real migrations (D-29), once per test.

    Same engine, same SQL as production; no create_all, so a model that drifts
    from migrations/ fails here instead of in production.
    """
    _remove_db()
    run_migrations(engine)


@pytest.fixture()
def client(fresh_db):
    # `with` runs the lifespan: migrations (already applied) and the seed.
    with TestClient(app) as c:
        yield c


@pytest.fixture()
def db(fresh_db):
    """A session on the fresh database, seeded, for service and bot tests."""
    with SessionLocal() as session:
        seed(session)  # no-op if the client fixture already seeded
        yield session


@pytest.fixture()
def uid(db):
    """ID admin ter-seed — dipakai test service/model yang butuh user_id."""
    return db.scalar(select(User).order_by(User.id)).id


@pytest.fixture()
def auth_client(client):
    resp = client.post(
        "/auth/login", data={"username": "admin", "password": "admin123"}
    )
    assert resp.status_code == 200, resp.text
    token = resp.json()["access_token"]
    client.headers.update({"Authorization": f"Bearer {token}"})
    return client
