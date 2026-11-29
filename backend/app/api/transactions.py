from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import PeriodQuery, get_current_user
from app.core.clock import now_local
from app.core.config import settings
from app.core.database import get_db
from app.models import Account, Category, Receipt, Transaction, User
from app.schemas.receipt import OCRDraft, OCRItem, OCRResult
from app.schemas.transaction import (
    QuickPreview,
    QuickPreviewIn,
    TransactionCreate,
    TransactionList,
    TransactionOut,
    TransactionQuick,
    TransactionUpdate,
    TransferCreate,
)
from app.services.categorizer import learn_from_correction, suggest_category
from app.services.budget import resolve_period
from app.services.parser import parse_quick_input
from app.services.period import period_bounds
from app.services.receipts import build_draft, process_receipt
from app.services.revisions import record_revision

router = APIRouter(
    prefix="/transactions",
    tags=["transactions"],
    dependencies=[Depends(get_current_user)],
)


def _assert_owned(db: Session, model, obj_id: int | None, user_id: int, label: str) -> None:
    """Pastikan account/category (bila di-set) milik user; cegah tempel data orang lain."""
    if obj_id is None:
        return
    obj = db.get(model, obj_id)
    if obj is None or obj.user_id != user_id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"{label} tidak ditemukan")


@router.get("", response_model=TransactionList)
def list_transactions(
    month: PeriodQuery = None,
    category_id: int | None = None,
    account_id: int | None = None,
    type: str | None = None,
    q: str | None = None,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> TransactionList:
    filters = [Transaction.user_id == user.id]
    if month is not None:
        # The same cycle window as analytics and budgets (D-32).
        period, day = resolve_period(db, user.id, month)
        start, end = period_bounds(period, day)
        filters.append(Transaction.occurred_at >= start)
        filters.append(Transaction.occurred_at <= end)
    if category_id is not None:
        filters.append(Transaction.category_id == category_id)
    if account_id is not None:
        filters.append(Transaction.account_id == account_id)
    if type is not None:
        filters.append(Transaction.type == type)
    if q:
        filters.append(Transaction.description.ilike(f"%{q}%"))

    total = db.scalar(select(func.count()).select_from(Transaction).where(*filters))
    stmt = (
        select(Transaction)
        .where(*filters)
        .order_by(Transaction.occurred_at.desc(), Transaction.id.desc())
        .limit(limit)
        .offset(offset)
    )
    items = list(db.scalars(stmt).all())
    return TransactionList(items=items, total=total or 0, limit=limit, offset=offset)


@router.post("", response_model=TransactionOut, status_code=status.HTTP_201_CREATED)
def create_transaction(
    payload: TransactionCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Transaction:
    data = payload.model_dump()
    if data.get("occurred_at") is None:
        data["occurred_at"] = now_local()
    _assert_owned(db, Account, data.get("account_id"), user.id, "Akun")
    _assert_owned(db, Account, data.get("dest_account_id"), user.id, "Akun tujuan")
    _assert_owned(db, Category, data.get("category_id"), user.id, "Kategori")
    # a receipt of another user would leak its merchant into this user's top merchants
    _assert_owned(db, Receipt, data.get("receipt_id"), user.id, "Struk")
    tx = Transaction(user_id=user.id, **data)
    db.add(tx)
    db.flush()
    db.commit()
    db.refresh(tx)
    return tx


def _resolve_quick(db: Session, user: User, text: str):
    """The one place that turns free text into (parsed, category, account).

    Used by `quick_add` (saves) and `quick_preview` (does not), so the chips the web shows
    while typing can never differ from what Enter saves (D-42).
    """
    parsed = parse_quick_input(text, now_local())
    if parsed is None:
        return None, None, None
    category = suggest_category(db, parsed.description, parsed.type, user.id)
    account = db.scalars(
        select(Account).where(Account.user_id == user.id).order_by(Account.id)
    ).first()
    return parsed, category, account


@router.post("/quick/preview", response_model=QuickPreview)
def quick_preview(
    payload: QuickPreviewIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> QuickPreview:
    """Guess for the Catat Cepat chips. Saves nothing and learns nothing.

    Unreadable text is a normal state while typing, so it is 200 with `readable: false`,
    not a 422. POST, not GET, so the text stays out of URLs and access logs.
    """
    parsed, category, account = _resolve_quick(db, user, payload.text)
    if parsed is None:
        return QuickPreview(readable=False)
    return QuickPreview(
        readable=True,
        amount=parsed.amount,
        type=parsed.type,
        description=parsed.description or None,
        occurred_at=parsed.occurred_at,
        category=category,
        account=account,
    )


@router.post("/quick", response_model=TransactionOut, status_code=status.HTTP_201_CREATED)
def quick_add(
    payload: TransactionQuick,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Transaction:
    """Quick-add via teks bebas (mis. "makan 15k") — parser sama dengan bot."""
    parsed, category, account = _resolve_quick(db, user, payload.text)
    if parsed is None:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Nominal tidak terbaca. Contoh: makan 15k / gojek 24rb",
        )
    tx = Transaction(
        user_id=user.id,
        amount=parsed.amount,
        type=parsed.type,
        category_id=category.id if category else None,
        account_id=account.id if account else None,
        description=parsed.description or None,
        occurred_at=parsed.occurred_at,
        source="web",
        raw_input=payload.text,
    )
    db.add(tx)
    db.flush()
    db.commit()
    db.refresh(tx)
    return tx


@router.post("/transfer", response_model=TransactionOut, status_code=status.HTTP_201_CREATED)
def create_transfer(
    payload: TransferCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Transaction:
    """Pindah saldo antar akun (bukan pengeluaran/pemasukan)."""
    if payload.account_id == payload.dest_account_id:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "Akun asal dan tujuan harus beda"
        )
    _assert_owned(db, Account, payload.account_id, user.id, "Akun asal")
    _assert_owned(db, Account, payload.dest_account_id, user.id, "Akun tujuan")
    tx = Transaction(
        user_id=user.id,
        amount=payload.amount,
        type="transfer",
        account_id=payload.account_id,
        dest_account_id=payload.dest_account_id,
        description=payload.description,
        occurred_at=payload.occurred_at or now_local(),
        source="web",
    )
    db.add(tx)
    db.flush()
    db.commit()
    db.refresh(tx)
    return tx


@router.post("/ocr", response_model=OCRResult)
def ocr_transaction(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> OCRResult:
    """Unggah foto struk → simpan + OCR → kembalikan draft untuk dikonfirmasi.

    Draft belum tersimpan sebagai transaksi; client mengirim POST /transactions
    dengan receipt_id untuk mempersisten.
    """
    image_bytes = file.file.read()
    if len(image_bytes) > settings.ocr_max_image_mb * 1024 * 1024:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            f"Gambar melebihi {settings.ocr_max_image_mb} MB",
        )
    media_type = file.content_type or "image/jpeg"
    receipt, extraction = process_receipt(db, image_bytes, user.id, media_type)

    if extraction is None:
        return OCRResult(receipt_id=receipt.id, ocr_status=receipt.ocr_status)

    draft = build_draft(db, extraction, user.id)
    return OCRResult(
        receipt_id=receipt.id,
        ocr_status=receipt.ocr_status,
        merchant=extraction.merchant,
        confidence=extraction.confidence,
        items=[OCRItem(name=i.name, qty=i.qty, price=i.price) for i in extraction.items],
        draft=OCRDraft(
            amount=draft.amount,
            type=draft.type,
            category_id=draft.category_id,
            category_name=draft.category_name,
            description=draft.description,
            occurred_at=draft.occurred_at,
        ),
    )


def _same_value(current, new) -> bool:
    """True when setting `new` would leave the stored value as it is."""
    if isinstance(new, datetime) and new.tzinfo is None:
        new = new.replace(tzinfo=timezone.utc)  # a naive time is UTC, as in UtcDateTime
    return current == new


def _get_owned_tx(db: Session, tx_id: int, user_id: int) -> Transaction:
    tx = db.get(Transaction, tx_id)
    if tx is None or tx.user_id != user_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Transaksi tidak ditemukan")
    return tx


@router.get("/{tx_id}", response_model=TransactionOut)
def get_transaction(
    tx_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> Transaction:
    return _get_owned_tx(db, tx_id, user.id)


@router.patch("/{tx_id}", response_model=TransactionOut)
def update_transaction(
    tx_id: int,
    payload: TransactionUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Transaction:
    tx = _get_owned_tx(db, tx_id, user.id)

    changes = payload.model_dump(exclude_unset=True)
    _assert_owned(db, Account, changes.get("account_id"), user.id, "Akun")
    _assert_owned(db, Category, changes.get("category_id"), user.id, "Kategori")

    old_category_id = tx.category_id

    # Keep the old version only when something really changes (D-27); the revision
    # is added before the setattr loop, so it holds the old values, and it is
    # committed together with the change below.
    if any(not _same_value(getattr(tx, field), value) for field, value in changes.items()):
        record_revision(db, tx, "update", "web")

    # no balance bookkeeping: balances are computed from transactions (D-26)
    for field, value in changes.items():
        setattr(tx, field, value)

    db.commit()
    db.refresh(tx)

    # Belajar dari koreksi kategori (samakan perilaku dengan bot): saat user
    # memindahkan transaksi ke kategori lain, petakan token deskripsi ke kategori itu.
    if (
        "category_id" in changes
        and tx.category_id is not None
        and tx.category_id != old_category_id
        and tx.description
    ):
        category = db.get(Category, tx.category_id)
        if category is not None:
            learn_from_correction(db, tx.description, category)

    return tx


@router.delete("/{tx_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_transaction(
    tx_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> None:
    tx = _get_owned_tx(db, tx_id, user.id)
    record_revision(db, tx, "delete", "web")  # D-27: before the row is gone
    db.delete(tx)
    db.commit()

