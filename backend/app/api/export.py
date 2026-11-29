import csv
import io

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import PeriodQuery, get_current_user
from app.core.database import get_db
from app.models import Transaction, User
from app.services.budget import resolve_period
from app.services.period import period_bounds

router = APIRouter(tags=["export"], dependencies=[Depends(get_current_user)])


@router.get("/export")
def export_csv(
    month: PeriodQuery = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> StreamingResponse:
    stmt = (
        select(Transaction)
        .where(Transaction.user_id == user.id)
        .order_by(Transaction.occurred_at)
    )
    if month is not None:
        period, day = resolve_period(db, user.id, month)
        start, end = period_bounds(period, day)
        stmt = stmt.where(Transaction.occurred_at >= start, Transaction.occurred_at <= end)
    rows = db.scalars(stmt).all()

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["tanggal", "tipe", "kategori", "akun", "deskripsi", "jumlah", "sumber"])
    for tx in rows:
        writer.writerow([
            tx.occurred_at.isoformat(),
            tx.type,
            tx.category.name if tx.category else "",
            tx.account.name if tx.account else "",
            tx.description or "",
            tx.amount,  # plain integer rupiah
            tx.source,
        ])
    buffer.seek(0)
    filename = f"tomo-{month or 'semua'}.csv"
    return StreamingResponse(
        iter([buffer.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
