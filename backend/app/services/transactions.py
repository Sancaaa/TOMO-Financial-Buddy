"""Transaction rules shared by the history list, the CSV export, bulk changes and quick add (M16).

Errors are plain exceptions so this module knows nothing about HTTP: `ValueError` means
"the request is wrong" (the API answers 422), `LookupError` means "not found" (404).
"""

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from sqlalchemy import Select, case, func, or_, select
from sqlalchemy.orm import Session

from app.core.clock import LOCAL_TZ
from app.models import Account, Category, Transaction, TransactionRevision, User
from app.services.budget import resolve_period
from app.services.categorizer import learn_from_correction
from app.services.period import period_bounds
from app.services.revisions import record_revision


# --- default account & category (FR-6.8) --------------------------------------

def default_category(db: Session, user_id: int, ttype: str) -> Category | None:
    """Fallback category ('Lainnya') when a non-transfer transaction has no category."""
    if ttype not in ("expense", "income"):
        return None
    return db.scalar(
        select(Category)
        .where(
            Category.user_id == user_id,
            Category.type == ttype,
            func.lower(Category.name) == "lainnya",
        )
        .order_by(Category.id)
    )


def default_account(db: Session, user: User) -> Account | None:
    """The account quick add, the bot and OCR use when none is named.

    The chosen one if it still exists, is the user's and is not archived; otherwise the
    first active account (what the app did before the choice existed); otherwise None.
    An archived account is out of the pickers (M17), so it can never be the default.
    """
    chosen = (user.settings or {}).get("default_account_id")
    if isinstance(chosen, int):
        account = db.get(Account, chosen)
        if account is not None and account.user_id == user.id and account.archived_at is None:
            return account
    return db.scalars(
        select(Account)
        .where(Account.user_id == user.id, Account.archived_at.is_(None))
        .order_by(Account.id)
    ).first()


def set_default_account(db: Session, user: User, account_id: int) -> None:
    account = db.get(Account, account_id)
    if account is None or account.user_id != user.id:
        raise ValueError("Akun tidak ditemukan")
    if account.archived_at is not None:
        raise ValueError("Akun ini sudah diarsipkan")
    s = dict(user.settings or {})  # a copy, or SQLAlchemy does not see the JSON change
    s["default_account_id"] = account.id
    user.settings = s
    db.commit()


# --- filters shared by GET /transactions and GET /export ----------------------

@dataclass
class TxFilter:
    month: str | None = None
    category_ids: list[int] = field(default_factory=list)
    account_ids: list[int] = field(default_factory=list)
    type: str | None = None
    q: str | None = None
    date_from: date | None = None
    date_to: date | None = None
    amount_min: int | None = None
    amount_max: int | None = None
    sources: list[str] = field(default_factory=list)

    def validate(self) -> None:
        if self.month is not None and (self.date_from or self.date_to):
            raise ValueError("Pilih periode atau rentang tanggal, salah satu saja")
        if self.date_from and self.date_to and self.date_from > self.date_to:
            raise ValueError("Tanggal awal harus sebelum tanggal akhir")
        if (
            self.amount_min is not None
            and self.amount_max is not None
            and self.amount_min > self.amount_max
        ):
            raise ValueError("Nominal minimum tidak boleh lebih besar dari maksimum")


def _day_start(d: date) -> datetime:
    return datetime(d.year, d.month, d.day, tzinfo=LOCAL_TZ)


def build_where(db: Session, user: User, f: TxFilter) -> list:
    """SQL conditions for the filter. No month and no range means all time."""
    f.validate()
    where = [Transaction.user_id == user.id]
    if f.month is not None:
        # The same cycle window as analytics and budgets (D-32).
        period, day = resolve_period(db, user.id, f.month)
        start, end = period_bounds(period, day)
        where += [Transaction.occurred_at >= start, Transaction.occurred_at <= end]
    if f.date_from is not None:
        where.append(Transaction.occurred_at >= _day_start(f.date_from))
    if f.date_to is not None:
        # inclusive local day: up to a microsecond before the next midnight, like period_bounds
        end = _day_start(f.date_to + timedelta(days=1)) - timedelta(microseconds=1)
        where.append(Transaction.occurred_at <= end)
    if f.category_ids:
        where.append(Transaction.category_id.in_(f.category_ids))
    if f.account_ids:
        # a transfer into GoPay belongs to GoPay's history too
        where.append(
            or_(
                Transaction.account_id.in_(f.account_ids),
                Transaction.dest_account_id.in_(f.account_ids),
            )
        )
    if f.type is not None:
        where.append(Transaction.type == f.type)
    if f.q:
        like = f"%{f.q}%"
        where.append(or_(Transaction.description.ilike(like), Transaction.note.ilike(like)))
    if f.amount_min is not None:
        where.append(Transaction.amount >= f.amount_min)
    if f.amount_max is not None:
        where.append(Transaction.amount <= f.amount_max)
    if f.sources:
        where.append(Transaction.source.in_(f.sources))
    return where


def _order(sort: str) -> list:
    newest = [Transaction.occurred_at.desc(), Transaction.id.desc()]
    if sort == "date_asc":
        return [Transaction.occurred_at.asc(), Transaction.id.asc()]
    if sort == "amount_desc":
        return [Transaction.amount.desc(), *newest]
    if sort == "amount_asc":
        return [Transaction.amount.asc(), *newest]
    return newest


def filtered_query(db: Session, user: User, f: TxFilter, sort: str = "date_desc") -> Select:
    return select(Transaction).where(*build_where(db, user, f)).order_by(*_order(sort))


def totals(db: Session, user: User, f: TxFilter) -> tuple[int, int, int]:
    """(count, total_in, total_out) over ALL matching rows. Transfers are in neither sum."""
    income = case((Transaction.type == "income", Transaction.amount), else_=0)
    expense = case((Transaction.type == "expense", Transaction.amount), else_=0)
    row = db.execute(
        select(
            func.count(),
            func.coalesce(func.sum(income), 0),
            func.coalesce(func.sum(expense), 0),
        )
        .select_from(Transaction)
        .where(*build_where(db, user, f))
    ).one()
    return int(row[0]), int(row[1]), int(row[2])


# --- revisions view -----------------------------------------------------------

_REVISION_KEYS = (
    "amount", "type", "category_id", "account_id", "dest_account_id",
    "description", "note", "occurred_at",
)


def list_revisions(db: Session, user: User, tx_id: int) -> list[dict]:
    """Old versions of one transaction, newest first. Works for a deleted one too."""
    own = db.get(Transaction, tx_id)
    revs = db.scalars(
        select(TransactionRevision)
        .where(TransactionRevision.user_id == user.id, TransactionRevision.transaction_id == tx_id)
        .order_by(TransactionRevision.id.desc())
    ).all()
    if (own is None or own.user_id != user.id) and not revs:
        raise LookupError("Transaksi tidak ditemukan")
    return [
        {
            "id": r.id,
            "action": r.action,
            "changed_at": r.changed_at,
            "source": r.source,
            "old": {k: (r.old_row or {}).get(k) for k in _REVISION_KEYS},
        }
        for r in revs
    ]


# An adjustment row is computed from the balance at the moment it was made, so editing
# it would silently break that balance; delete it and adjust again (M17).
ADJUSTMENT_LOCKED = "Penyesuaian saldo tidak bisa diubah. Hapus lalu sesuaikan lagi ya."


# --- bulk change --------------------------------------------------------------

def _owned(db: Session, model, obj_id: int, user: User, label: str):
    obj = db.get(model, obj_id)
    if obj is None or obj.user_id != user.id:
        raise ValueError(f"{label} tidak ditemukan")
    return obj


def bulk_change(
    db: Session,
    user: User,
    ids: list[int],
    action: str,
    category_id: int | None = None,
    account_id: int | None = None,
) -> int:
    """Change or delete many rows, all or nothing. Return how many rows really changed."""
    rows = list(
        db.scalars(
            select(Transaction).where(Transaction.user_id == user.id, Transaction.id.in_(ids))
        )
    )
    if len(rows) != len(set(ids)):
        raise LookupError("Transaksi tidak ditemukan")  # one foreign id: nothing changes
    if action != "delete" and any(tx.source == "adjustment" for tx in rows):
        raise ValueError(ADJUSTMENT_LOCKED)  # deleting one stays allowed

    category = None
    if action == "set_category":
        if category_id is not None:
            category = _owned(db, Category, category_id, user, "Kategori")
        if any(tx.type == "transfer" for tx in rows):
            raise ValueError("Transfer tidak punya kategori")
        changed = [tx for tx in rows if tx.category_id != category_id]
    elif action == "set_account":
        _owned(db, Account, account_id, user, "Akun")
        # checked for every row first, so a failure leaves nothing half done
        if any(tx.type == "transfer" and tx.dest_account_id == account_id for tx in rows):
            raise ValueError("Akun asal dan tujuan harus beda")
        changed = [tx for tx in rows if tx.account_id != account_id]
    else:  # delete
        changed = rows

    # the categorizer learns from the rows whose category really moved, as a single PATCH does
    to_learn = (
        [tx.description for tx in changed if tx.description]
        if action == "set_category" and category is not None
        else []
    )
    for tx in changed:
        record_revision(db, tx, "delete" if action == "delete" else "update", "web")
        if action == "delete":
            db.delete(tx)
        elif action == "set_category":
            tx.category_id = category_id
        else:
            tx.account_id = account_id
    db.commit()

    for description in to_learn:  # learn_from_correction commits by itself
        learn_from_correction(db, description, category)
    return len(changed)
