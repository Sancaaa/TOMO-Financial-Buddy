import sqlite3
import tarfile
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import text

from app.core.database import engine
from scripts import backup


def _d(y, m, d, h=12):
    return datetime(y, m, d, h)


def test_select_keep_newest_per_day_across_month_boundary():
    stamps = [_d(2026, 10, 31, 3), _d(2026, 10, 31, 23), _d(2026, 11, 1, 2), _d(2026, 11, 1, 22)]
    assert backup.select_keep(stamps) == {_d(2026, 10, 31, 23), _d(2026, 11, 1, 22)}


def test_select_keep_limits():
    start = _d(2026, 11, 9)
    daily = [start - timedelta(days=i) for i in range(40)]  # 9 Nov back to 1 Oct
    monthly = [_d(2026, m, 15) for m in range(1, 10)] + [_d(2025, 12, 15)]
    keep = backup.select_keep(daily + monthly)
    # the last 14 days are all kept
    assert all(start - timedelta(days=i) in keep for i in range(14))
    # a day outside the 14 that is not the newest of its month is deleted
    assert start - timedelta(days=20) not in keep  # 20 Oct: newer ones exist in October
    # newest of Oct is 31 Oct? no: daily has 1..31 Oct, 31 Oct is the newest and is kept
    assert _d(2026, 10, 31) in keep
    # 6 months with backups: Nov, Oct, Sep, Aug, Jul, Jun; May and older go
    assert _d(2026, 6, 15) in keep
    assert _d(2026, 5, 15) not in keep and _d(2025, 12, 15) not in keep


def test_select_keep_ignores_days_without_backups():
    stamps = [_d(2026, 11, 20), _d(2026, 11, 19), _d(2026, 10, 1)]
    assert backup.select_keep(stamps) == set(stamps)


def test_backup_of_migrated_db_and_receipts(fresh_db, tmp_path):
    with engine.begin() as c:
        c.execute(text("INSERT INTO users (username, password_hash, created_at) VALUES ('u1', 'x', '2026-01-01 00:00:00')"))
    with engine.connect() as c:
        tables = [r[0] for r in c.execute(text(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"))]
        counts = {t: c.execute(text(f'SELECT COUNT(*) FROM "{t}"')).scalar() for t in tables}
    assert counts["users"] == 1

    receipts = tmp_path / "receipts"
    (receipts / "sub").mkdir(parents=True)
    (receipts / "a.jpg").write_bytes(b"aaa")
    (receipts / "sub" / "b.jpg").write_bytes(b"bbbb")
    out = tmp_path / "backups"
    now = datetime(2026, 11, 29, 1, 2, 3, tzinfo=timezone.utc)
    backup.run(engine.url.render_as_string(hide_password=False), str(receipts), str(out), now=now)

    con = sqlite3.connect(out / "tomo-20261129-010203.db")
    try:
        for t, n in counts.items():
            assert con.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0] == n
    finally:
        con.close()
    with tarfile.open(out / "receipts-20261129-010203.tar.gz") as tar:
        assert sorted(tar.getnames()) == ["receipts/a.jpg", "receipts/sub/b.jpg"]
        assert tar.extractfile("receipts/sub/b.jpg").read() == b"bbbb"
    assert not list(out.glob(".*.tmp"))


def test_missing_receipts_folder_gives_empty_archive(fresh_db, tmp_path):
    url = engine.url.render_as_string(hide_password=False)
    backup.run(url, str(tmp_path / "nope"), str(tmp_path / "b"))
    (tar_path,) = (tmp_path / "b").glob("receipts-*.tar.gz")
    with tarfile.open(tar_path) as tar:
        assert tar.getnames() == []


def test_missing_database_fails_and_leaves_no_files(tmp_path):
    url = f"sqlite:///{(tmp_path / 'none.db').as_posix()}"
    with pytest.raises(FileNotFoundError):
        backup.run(url, str(tmp_path), str(tmp_path / "b"))
    assert list((tmp_path / "b").iterdir()) == []


def test_rotate_deletes_both_files_of_a_dropped_backup(tmp_path):
    # 20 days of backups: the oldest 6 days fall out of the 14-day window, except
    # the newest backup of its month, which the monthly rule keeps.
    base = datetime(2026, 11, 20)
    for i in range(20):
        stamp = (base - timedelta(days=i)).strftime("%Y%m%d-%H%M%S")
        (tmp_path / f"tomo-{stamp}.db").write_bytes(b"x")
        (tmp_path / f"receipts-{stamp}.tar.gz").write_bytes(b"x")
    (tmp_path / "notes.txt").write_text("not a backup")
    backup.rotate(tmp_path)
    names = {p.name for p in tmp_path.iterdir()}
    assert "notes.txt" in names
    assert "tomo-20261120-000000.db" in names and "receipts-20261120-000000.tar.gz" in names
    # 20 Nov back to 1 Nov = 20 days; 7 Nov is day 14 (kept), 6 Nov is dropped
    assert "tomo-20261107-000000.db" in names
    assert "tomo-20261106-000000.db" not in names
    assert "receipts-20261106-000000.tar.gz" not in names
