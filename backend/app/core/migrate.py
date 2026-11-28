"""Apply the numbered SQL files in `backend/migrations/` (D-29).

Each file runs in its own transaction together with its `schema_migrations` row,
so a file is either fully applied and recorded, or not applied at all.
"""

from pathlib import Path

from sqlalchemy.engine import Engine

MIGRATIONS_DIR = Path(__file__).resolve().parents[2] / "migrations"


def run_migrations(engine: Engine, directory: Path = MIGRATIONS_DIR) -> list[str]:
    """Apply every `*.sql` file not yet recorded, in filename order. Return the names applied."""
    applied: list[str] = []
    # The raw sqlite3 connection, because `executescript` is the only way to run a
    # multi-statement file. It commits first, so the BEGIN/COMMIT must be in the script.
    raw = engine.raw_connection()
    try:
        conn = raw.driver_connection
        # schema_migrations is created by 0001 itself, so it may not exist yet.
        has_table = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'"
        ).fetchall()
        done = (
            {row[0] for row in conn.execute("SELECT name FROM schema_migrations")}
            if has_table
            else set()
        )
        for path in sorted(directory.glob("*.sql")):
            if path.name in done:
                continue
            # File names come from our own repository, never from user input.
            script = (
                "BEGIN;\n"
                + path.read_text(encoding="utf-8")
                + "\nINSERT INTO schema_migrations (name, applied_at) "
                + f"VALUES ('{path.name}', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));\n"
                + "COMMIT;\n"
            )
            try:
                conn.executescript(script)
            except Exception:
                if conn.in_transaction:
                    conn.rollback()  # leave nothing half-applied
                raise
            applied.append(path.name)
    finally:
        raw.close()
    return applied
