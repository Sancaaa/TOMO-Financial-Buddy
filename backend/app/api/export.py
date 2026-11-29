import csv
import io

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.transactions import tx_filter
from app.core.database import get_db
from app.models import User
from app.services.transactions import TxFilter, filtered_query

router = APIRouter(tags=["export"], dependencies=[Depends(get_current_user)])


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
            tx.category.name if tx.category else "",
            tx.account.name if tx.account else "",
            tx.description or "",
            tx.note or "",
            tx.amount,  # plain integer rupiah
            tx.source,
        ])
    buffer.seek(0)
    return StreamingResponse(
        iter([buffer.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{_filename(f)}"'},
    )
