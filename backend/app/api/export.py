import csv
import io
import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from fastapi.responses import Response, StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.transactions import tx_filter
from app.core.database import get_db
from app.models import Account, Budget, Category, RecurringTx, SavingGoal, Transaction, User
from app.services.transactions import TxFilter, filtered_query

router = APIRouter(tags=["export"], dependencies=[Depends(get_current_user)])

# Prefixes spreadsheets interpret as formulas (gap S8, OWASP CSV injection).
_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _csv_safe(value: str | None) -> str:
    """Escape leading formula characters so spreadsheets open user text as plain text (S8)."""
    if not value:
        return ""
    return f"'{value}" if value[0] in _FORMULA_PREFIXES else value


def _filename(f: TxFilter) -> str:
    if f.month:
        return f"tomo-{f.month}.csv"
    if f.date_from or f.date_to:
        return f"tomo-{f.date_from or ''}_{f.date_to or ''}.csv"
    return "tomo-semua.csv"


@router.get("/export")
def export_csv(
    f: TxFilter = Depends(tx_filter),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> StreamingResponse:
    # the same filter rules as the history list; the file stays oldest first
    rows = db.scalars(filtered_query(db, user, f, "date_asc")).all()

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        ["tanggal", "tipe", "kategori", "akun", "deskripsi", "catatan", "jumlah", "sumber"]
    )
    for tx in rows:
        writer.writerow([
            tx.occurred_at.isoformat(),
            tx.type,
            _csv_safe(tx.category.name if tx.category else ""),
            _csv_safe(tx.account.name if tx.account else ""),
            _csv_safe(tx.description),
            _csv_safe(tx.note),
            tx.amount,  # plain integer rupiah
            tx.source,
        ])
    buffer.seek(0)
    return StreamingResponse(
        iter([buffer.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{_filename(f)}"'},
    )


@router.get("/export/all")
def export_all_json(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Response:
    """Full JSON export of the caller's own data (M20, pages.md 3.8)."""
    payload = {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "username": user.username,
        "accounts": [
            {"id": a.id, "name": a.name, "type": a.type, "opening_balance": a.opening_balance, "archived_at": a.archived_at.isoformat() if a.archived_at else None}
            for a in db.scalars(select(Account).where(Account.user_id == user.id).order_by(Account.id))
        ],
        "categories": [
            {"id": c.id, "name": c.name, "icon": c.icon, "type": c.type, "monthly_budget": c.monthly_budget, "budget_rollover": c.budget_rollover}
            for c in db.scalars(select(Category).where(Category.user_id == user.id).order_by(Category.id))
        ],
        "budgets": [
            {"id": b.id, "category_id": b.category_id, "period": b.period, "amount": b.amount}
            for b in db.scalars(select(Budget).where(Budget.user_id == user.id).order_by(Budget.id))
        ],
        "recurring": [
            {"id": r.id, "amount": r.amount, "type": r.type, "category_id": r.category_id, "account_id": r.account_id, "description": r.description, "frequency": r.frequency, "day_of_month": r.day_of_month, "weekday": r.weekday, "month": r.month, "ends_after": r.ends_after, "end_date": r.end_date.isoformat() if r.end_date else None, "active": r.active}
            for r in db.scalars(select(RecurringTx).where(RecurringTx.user_id == user.id).order_by(RecurringTx.id))
        ],
        "goals": [
            {"id": g.id, "name": g.name, "kind": g.kind, "target_amount": g.target_amount, "saved_amount": g.saved_amount, "target_date": g.target_date.isoformat() if g.target_date else None, "account_id": g.account_id}
            for g in db.scalars(select(SavingGoal).where(SavingGoal.user_id == user.id).order_by(SavingGoal.id))
        ],
        "transactions": [
            {"id": t.id, "amount": t.amount, "type": t.type, "category_id": t.category_id, "account_id": t.account_id, "dest_account_id": t.dest_account_id, "description": t.description, "note": t.note, "occurred_at": t.occurred_at.isoformat(), "source": t.source}
            for t in db.scalars(select(Transaction).where(Transaction.user_id == user.id).order_by(Transaction.occurred_at, Transaction.id))
        ],
    }
    return Response(
        content=json.dumps(payload, ensure_ascii=False, indent=2),
        media_type="application/json",
        headers={"Content-Disposition": 'attachment; filename="tomo-data.json"'},
    )
