import os
import shutil
from pathlib import Path

import pytest

# Arahkan ke SQLite sementara SEBELUM app diimpor, plus kredensial user awal.
_DB_PATH = Path(__file__).parent / "_test.db"
os.environ["DATABASE_URL"] = f"sqlite:///{_DB_PATH.as_posix()}"
os.environ["INITIAL_USERNAME"] = "admin"
os.environ["INITIAL_PASSWORD"] = "admin123"
os.environ["PUBLIC_ORIGIN"] = "https://testserver"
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


_BASE_URL = "https://testserver"
_ORIGIN = {"Origin": _BASE_URL}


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
    # https: the cookie is Secure, and the test cookie jar only returns Secure
    # cookies over https. The Origin header is what a browser would send.
    with TestClient(app, base_url=_BASE_URL, headers=_ORIGIN) as c:
        yield c


@pytest.fixture()
def make_client(client):
    """Factory for another browser (its own cookie jar), e.g. a second user.

    Depends on `client` so the lifespan (migrations, seed) has already run.
    """

    def make(username: str | None = None, password: str | None = None) -> TestClient:
        other = TestClient(app, base_url=_BASE_URL, headers=_ORIGIN)
        if username is not None:
            resp = other.post(
                "/auth/login", data={"username": username, "password": password}
            )
            assert resp.status_code == 204, resp.text
        return other

    return make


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
    assert resp.status_code == 204, resp.text  # the cookie jar keeps the session
    return client


@pytest.fixture(autouse=True)
def _reset_rate_limits():
    """The limiters are in-memory globals; every test starts with empty ones.

    Without this the per-IP login limit (all tests share one client IP) would
    trip on failures left behind by earlier tests.
    """
    from app.api import auth
    from app.bot import dispatcher

    for table in (auth._login_fails, auth._login_fails_ip, dispatcher._link_fails):
        table.clear()
