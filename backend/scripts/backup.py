"""Back up the database and the receipt photos (D-35).

    python -m scripts.backup

Run from backend/ (or inside the container: `docker compose exec -T api python -m scripts.backup`).
Settings: DATABASE_URL, RECEIPTS_DIR, BACKUP_DIR (see app/core/config.py).

Writes into BACKUP_DIR:
    tomo-YYYYMMDD-HHMMSS.db           consistent copy (sqlite3 online backup API)
    receipts-YYYYMMDD-HHMMSS.tar.gz   the receipts folder
The timestamp is UTC. Each file is written under a temporary name and renamed
when complete, so a half-written file never looks like a backup. Then old
backups are rotated (see `select_keep`). Exit code 0 only if everything worked.
Logs names and sizes only, never contents.
"""

import logging
import re
import sqlite3
import sys
import tarfile
from datetime import datetime, timezone
from pathlib import Path

from app.core.config import settings

log = logging.getLogger("backup")

KEEP_DAYS = 14
KEEP_MONTHS = 6
_STAMP = "%Y%m%d-%H%M%S"
_NAME = re.compile(r"^(?:tomo-(\d{8}-\d{6})\.db|receipts-(\d{8}-\d{6})\.tar\.gz)$")


def select_keep(stamps: list[datetime]) -> set[datetime]:
    """Which backups survive rotation.

    Keep the newest backup of each of the last KEEP_DAYS days that have a
    backup, plus the newest of each of the last KEEP_MONTHS months that have
    one. Days without a backup do not count, so a week of downtime does not
    push the older backups out.
    """
    keep: set[datetime] = set()
    days: set[tuple[int, int, int]] = set()
    months: set[tuple[int, int]] = set()
    for s in sorted(set(stamps), reverse=True):  # first seen per day/month = newest
        day, month = (s.year, s.month, s.day), (s.year, s.month)
        if day not in days and len(days) < KEEP_DAYS:
            days.add(day)
            keep.add(s)
        if month not in months and len(months) < KEEP_MONTHS:
            months.add(month)
            keep.add(s)
    return keep


def _sqlite_path(url: str) -> Path:
    prefix = "sqlite:///"
    if not url.startswith(prefix):
        raise ValueError("DATABASE_URL is not a sqlite:/// URL")
    return Path(url[len(prefix):])  # sqlite:////data/x.db -> /data/x.db


def backup_db(src: Path, dest: Path) -> None:
    if not src.is_file():  # sqlite3.connect would silently create an empty file
        raise FileNotFoundError(f"database file not found: {src.name}")
    tmp = dest.with_name(f".{dest.name}.tmp")
    tmp.unlink(missing_ok=True)
    try:
        s = sqlite3.connect(src)
        d = sqlite3.connect(tmp)
        try:
            s.backup(d)  # consistent even while the app writes (WAL)
            result = d.execute("PRAGMA integrity_check").fetchall()
        finally:
            d.close()
            s.close()
        if result != [("ok",)]:
            raise RuntimeError(f"integrity_check failed on the copy ({len(result)} rows)")
        tmp.replace(dest)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise


def backup_receipts(src: Path, dest: Path) -> None:
    tmp = dest.with_name(f".{dest.name}.tmp")
    tmp.unlink(missing_ok=True)
    try:
        with tarfile.open(tmp, "w:gz") as tar:
            if src.is_dir():  # missing/empty folder -> empty archive
                for f in sorted(src.rglob("*")):
                    if f.is_file():
                        tar.add(f, arcname=f"receipts/{f.relative_to(src).as_posix()}")
        tmp.replace(dest)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise


def rotate(backup_dir: Path) -> None:
    found: dict[datetime, list[Path]] = {}
    for p in backup_dir.iterdir():
        m = _NAME.match(p.name)
        if m:
            stamp = datetime.strptime(m.group(1) or m.group(2), _STAMP)
            found.setdefault(stamp, []).append(p)
    keep = select_keep(list(found))
    for stamp, files in sorted(found.items()):
        if stamp not in keep:
            for p in files:
                size = p.stat().st_size
                p.unlink()
                log.info("deleted %s (%d bytes)", p.name, size)


def run(db_url: str, receipts_dir: str, backup_dir: str, now: datetime | None = None) -> None:
    out = Path(backup_dir)
    out.mkdir(parents=True, exist_ok=True)
    stamp = (now or datetime.now(timezone.utc)).strftime(_STAMP)
    db_dest = out / f"tomo-{stamp}.db"
    tar_dest = out / f"receipts-{stamp}.tar.gz"
    backup_db(_sqlite_path(db_url), db_dest)
    log.info("wrote %s (%d bytes)", db_dest.name, db_dest.stat().st_size)
    backup_receipts(Path(receipts_dir), tar_dest)
    log.info("wrote %s (%d bytes)", tar_dest.name, tar_dest.stat().st_size)
    rotate(out)


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    try:
        run(settings.database_url, settings.receipts_dir, settings.backup_dir)
    except Exception as exc:  # any failure must give a non-zero exit code
        log.error("backup FAILED: %s: %s", type(exc).__name__, exc)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
