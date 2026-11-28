import sqlite3

import pytest
from sqlalchemy import create_engine, text

from app.core.database import Base, engine
from app.core.migrate import run_migrations
import app.models  # noqa: F401  (registers every table on Base.metadata)


def test_all_migrations_recorded_and_rerun_is_a_noop(fresh_db):
    assert run_migrations(engine) == []  # fresh_db already applied everything
    with engine.connect() as conn:
        names = [r[0] for r in conn.execute(text("SELECT name FROM schema_migrations"))]
    assert names[0] == "0001_init.sql"


def test_sqlite_settings_on_every_connection(fresh_db):
    with engine.connect() as conn:
        assert conn.execute(text("PRAGMA journal_mode")).scalar() == "wal"
        assert conn.execute(text("PRAGMA foreign_keys")).scalar() == 1
        assert conn.execute(text("PRAGMA busy_timeout")).scalar() == 5000


def test_models_match_the_sql(fresh_db):
    """Every model table and column exists in the migrated database."""
    with engine.connect() as conn:
        for table in Base.metadata.sorted_tables:
            rows = conn.execute(text(f"PRAGMA table_info({table.name})")).all()
            assert rows, f"table {table.name} missing from migrations"
            sql_columns = {r[1]: r for r in rows}
            assert set(sql_columns) == {c.name for c in table.columns}, table.name
            for column in table.columns:
                declared = sql_columns[column.name][2].upper()
                if "amount" in column.name or "balance" in column.name or column.name in (
                    "monthly_budget", "total"
                ):
                    assert declared == "BIGINT", f"{table.name}.{column.name} is {declared}"


def test_failed_migration_leaves_nothing_behind(tmp_path):
    (tmp_path / "0001_a.sql").write_text(
        "CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL);"
        "CREATE TABLE a (id INTEGER);"
    )
    (tmp_path / "0002_bad.sql").write_text("CREATE TABLE b (id INTEGER); NOT SQL;")
    eng = create_engine(f"sqlite:///{(tmp_path / 't.db').as_posix()}")
    with pytest.raises(sqlite3.OperationalError):
        run_migrations(eng, tmp_path)
    with eng.connect() as conn:
        tables = {r[0] for r in conn.execute(text("SELECT name FROM sqlite_master WHERE type='table'"))}
        recorded = [r[0] for r in conn.execute(text("SELECT name FROM schema_migrations"))]
    assert "a" in tables              # 0001 was applied and kept
    assert "b" not in tables          # 0002 was rolled back as a whole
    assert recorded == ["0001_a.sql"]  # and not recorded
    eng.dispose()
