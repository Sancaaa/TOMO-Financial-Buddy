from datetime import date, datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy.orm import Session

from app.api.deps import PeriodQuery, get_current_user
from app.core.clock import now_local
from app.core.config import settings
from app.core.database import get_db
from app.models import Account, Category, Receipt, Transaction, User
from app.schemas.receipt import OCRDraft, OCRItem, OCRResult
from app.schemas.transaction import (
    BatchCreate,
    BulkChange,
    BulkResult,
    QuickBatchIn,
    QuickBatchItem,
    QuickBatchOut,
    QuickPreview,
    QuickPreviewIn,
    RevisionOut,
    SortKey,
    Source,
    TransactionCreate,
    TransactionList,
    TransactionOut,
    TransactionQuick,
    TransactionUpdate,
    TransferCreate,
)
from app.services.categorizer import learn_from_correction, suggest_category
from app.services.money import MAX_AMOUNT
from app.services.parser import (
    ParsedTransfer,
    TransferError,
    extract_account,
    parse_quick_input,
    parse_transfer_input,
)
from app.services.receipts import build_draft, process_receipt
from app.services.revisions import record_revision
from app.services.storage import detect_image_media_type
from app.services.transactions import (
    ADJUSTMENT_LOCKED,
    TxFilter,
    bulk_change,
    default_account,
    default_category,
    filtered_query,
    list_revisions,
    totals,
)

router = APIRouter(
    prefix="/transactions",
    tags=["transactions"],
    dependencies=[Depends(get_current_user)],
)


def _build_checked(db: Session, user: User, item: TransactionCreate) -> Transaction:
    """A Transaction from a create payload, after every id in it is proven to be the caller's."""
    data = item.model_dump()
    if item.source == "adjustment" and not (
        item.type == "transfer" and (item.account_id is None) != (item.dest_account_id is None)
    ):
        # only undo of a deleted adjustment sends this; anything else would fake one
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Penyesuaian saldo harus berupa transfer dengan satu akun saja",
        )
    if data.get("occurred_at") is None:
        data["occurred_at"] = now_local()
    _assert_owned(db, Account, data.get("account_id"), user.id, "Akun")
    _assert_owned(db, Account, data.get("dest_account_id"), user.id, "Akun tujuan")
    _assert_owned(db, Category, data.get("category_id"), user.id, "Kategori")
    # Default uncategorised expense/income entries to the user's "Lainnya" category.
    if data.get("type") in ("expense", "income") and data.get("category_id") is None:
        fallback = default_category(db, user.id, data["type"])
        if fallback is not None:
            data["category_id"] = fallback.id
    # a receipt of another user would leak its merchant into this user's top merchants
    _assert_owned(db, Receipt, data.get("receipt_id"), user.id, "Struk")
    return Transaction(user_id=user.id, **data)


def _assert_owned(db: Session, model, obj_id: int | None, user_id: int, label: str) -> None:
    """Pastikan account/category (bila di-set) milik user; cegah tempel data orang lain."""
    if obj_id is None:
        return
    obj = db.get(model, obj_id)
    if obj is None or obj.user_id != user_id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"{label} tidak ditemukan")


def tx_filter(
    month: PeriodQuery = None,
    category_id: Annotated[list[int] | None, Query(max_length=50)] = None,
    account_id: Annotated[list[int] | None, Query(max_length=50)] = None,
    type: str | None = None,
    q: str | None = None,
    date_from: Annotated[date | None, Query(alias="from")] = None,
    date_to: Annotated[date | None, Query(alias="to")] = None,
    amount_min: Annotated[int | None, Query(ge=1, le=MAX_AMOUNT)] = None,
    amount_max: Annotated[int | None, Query(ge=1, le=MAX_AMOUNT)] = None,
    source: Annotated[list[Source] | None, Query(max_length=10)] = None,
) -> TxFilter:
    """Query string -> TxFilter. Shared with GET /export so both obey the same rules."""
    f = TxFilter(
        month=month,
        category_ids=category_id or [],
        account_ids=account_id or [],
        type=type,
        q=q,
        date_from=date_from,
        date_to=date_to,
        amount_min=amount_min,
        amount_max=amount_max,
        sources=list(source or []),
    )
    try:
        f.validate()
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc))
    return f


@router.get("", response_model=TransactionList)
def list_transactions(
    f: TxFilter = Depends(tx_filter),
    sort: SortKey = "date_desc",
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> TransactionList:
    count, total_in, total_out = totals(db, user, f)
    items = list(
        db.scalars(filtered_query(db, user, f, sort).limit(limit).offset(offset)).all()
    )
    return TransactionList(
        items=items, total=count, limit=limit, offset=offset,
        total_in=total_in, total_out=total_out, net=total_in - total_out,
    )


@router.post("", response_model=TransactionOut, status_code=status.HTTP_201_CREATED)
def create_transaction(
    payload: TransactionCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Transaction:
    tx = _build_checked(db, user, payload)
    db.add(tx)
    db.flush()
    db.commit()
    db.refresh(tx)
    return tx


@router.post("/batch", response_model=list[TransactionOut], status_code=status.HTTP_201_CREATED)
def create_batch(
    payload: BatchCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[Transaction]:
    """Save many at once (Catat banyak; also undoes a bulk delete). All or nothing."""
    # every item is checked before anything is added, and there is one commit
    txs = [_build_checked(db, user, item) for item in payload.items]
    db.add_all(txs)
    db.flush()
    db.commit()
    for tx in txs:
        db.refresh(tx)
    return txs


def _resolve_quick(db: Session, user: User, text: str, account_id: int | None = None):
    """The one place that turns free text into (parsed, category, account, dest_account).

    Used by `quick_add` (saves), `quick_preview` and `preview-batch` (do not), so the chips
    the web shows while typing can never differ from what Enter saves (D-42). Detects transfers
    (`tf`, `transfer`, `pindah`/`pindahin`, `topup`, `tarik/setor tunai`) and active accounts
    named in `text` (same parser as Telegram).
    """
    from sqlalchemy import select

    now = now_local()
    active = list(
        db.scalars(
            select(Account)
            .where(Account.user_id == user.id, Account.archived_at.is_(None))
            .order_by(Account.id)
        ).all()
    )

    tf = parse_transfer_input(text, active, now)
    if isinstance(tf, TransferError):
        return tf, None, None, None
    if isinstance(tf, ParsedTransfer):
        by_id = {a.id: a for a in active}
        return tf, None, by_id.get(tf.account_id), by_id.get(tf.dest_account_id)

    matched_acc = None
    candidate = text
    if account_id is None:
        matched_acc, stripped = extract_account(text, active)
        candidate = stripped if matched_acc is not None else text

    parsed = parse_quick_input(candidate, now)
    if parsed is None and matched_acc is not None:
        parsed, matched_acc = parse_quick_input(text, now), None
    if parsed is None:
        return None, None, None, None
    category = suggest_category(db, parsed.description, parsed.type, user.id)
    account = (
        db.get(Account, account_id)
        if account_id is not None
        else (matched_acc or default_account(db, user))
    )
    return parsed, category, account, None


def _preview(parsed, category, account, dest_account=None) -> QuickPreview:
    if parsed is None:
        return QuickPreview(readable=False)
    if isinstance(parsed, TransferError):
        plain = parsed.message.replace("<code>", "").replace("</code>", "").replace("\n", " ")
        return QuickPreview(readable=False, error=plain)
    is_tf = isinstance(parsed, ParsedTransfer)
    return QuickPreview(
        readable=True,
        amount=parsed.amount,
        type="transfer" if is_tf else parsed.type,
        description=parsed.description or None,
        # Normalise to UTC to match saved TransactionOut timestamps (D-36, closes gap O14).
        occurred_at=parsed.occurred_at.astimezone(timezone.utc),
        category=None if is_tf else category,
        account=account,
        dest_account=dest_account if is_tf else None,
        fee=parsed.fee if is_tf else 0,
        fee_deducted=parsed.fee_deducted if is_tf else False,
    )


def _transfer_rows(
    db: Session,
    user_id: int,
    *,
    amount: int,
    account_id: int,
    dest_account_id: int,
    fee: int,
    fee_deducted: bool,
    occurred_at: datetime,
    description: str | None = None,
    note: str | None = None,
    raw_input: str | None = None,
) -> list[Transaction]:
    if fee_deducted and fee >= amount:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Potongan harus lebih kecil dari nominal transfer",
        )
    transfer_amount = amount - fee if fee_deducted else amount
    rows = [
        Transaction(
            user_id=user_id,
            amount=transfer_amount,
            type="transfer",
            account_id=account_id,
            dest_account_id=dest_account_id,
            description=description,
            note=note,
            occurred_at=occurred_at,
            source="web",
            raw_input=raw_input,
        )
    ]
    if fee > 0:
        src_acc = db.get(Account, account_id)
        dst_acc = db.get(Account, dest_account_id)
        fee_desc = f"Biaya transfer {src_acc.name if src_acc else '?'} → {dst_acc.name if dst_acc else '?'}"
        fee_cat = suggest_category(db, fee_desc, "expense", user_id)
        rows.append(
            Transaction(
                user_id=user_id,
                amount=fee,
                type="expense",
                category_id=fee_cat.id if fee_cat else None,
                account_id=account_id,
                description=fee_desc,
                occurred_at=occurred_at,
                source="web",
            )
        )
    return rows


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
    _assert_owned(db, Account, payload.account_id, user.id, "Akun")
    return _preview(*_resolve_quick(db, user, payload.text, payload.account_id))


@router.post("/quick/preview-batch", response_model=QuickBatchOut)
def quick_preview_batch(
    payload: QuickBatchIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> QuickBatchOut:
    """Catat banyak: the same guess as `quick/preview`, one per line, same order. Saves nothing."""
    _assert_owned(db, Account, payload.account_id, user.id, "Akun")
    items = []
    for line in payload.lines:
        guess = _preview(*_resolve_quick(db, user, line, payload.account_id))
        items.append(QuickBatchItem(line=line, **guess.model_dump()))
    return QuickBatchOut(items=items)


@router.post("/quick", response_model=TransactionOut, status_code=status.HTTP_201_CREATED)
def quick_add(
    payload: TransactionQuick,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Transaction:
    """Quick-add via teks bebas (mis. "makan 15k" atau "tf bca qris 200k") — parser sama dengan bot."""
    _assert_owned(db, Account, payload.account_id, user.id, "Akun")
    parsed, category, account, dest_account = _resolve_quick(
        db, user, payload.text, payload.account_id
    )
    if parsed is None:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Nominal tidak terbaca. Contoh: makan 15k / tf bca qris 200k",
        )
    if isinstance(parsed, TransferError):
        plain = parsed.message.replace("<code>", "").replace("</code>", "").replace("\n", " ")
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, plain)
    is_tf = isinstance(parsed, ParsedTransfer)
    if is_tf:
        rows = _transfer_rows(
            db,
            user.id,
            amount=parsed.amount,
            account_id=account.id,
            dest_account_id=dest_account.id,
            fee=parsed.fee,
            fee_deducted=parsed.fee_deducted,
            occurred_at=parsed.occurred_at,
            description=parsed.description or None,
            raw_input=payload.text,
        )
        db.add_all(rows)
        tx = rows[0]
    else:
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
    """Pindah saldo antar akun (bukan pengeluaran/pemasukan). Optional `fee` becomes an expense on source."""
    if payload.account_id == payload.dest_account_id:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "Akun asal dan tujuan harus beda"
        )
    _assert_owned(db, Account, payload.account_id, user.id, "Akun asal")
    _assert_owned(db, Account, payload.dest_account_id, user.id, "Akun tujuan")
    rows = _transfer_rows(
        db,
        user.id,
        amount=payload.amount,
        account_id=payload.account_id,
        dest_account_id=payload.dest_account_id,
        fee=payload.fee,
        fee_deducted=payload.fee_deducted,
        occurred_at=payload.occurred_at or now_local(),
        description=payload.description,
        note=payload.note,
    )
    db.add_all(rows)
    db.flush()
    db.commit()
    db.refresh(rows[0])
    return rows[0]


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
    # Stream in chunks so an oversized upload is refused without buffering it all in RAM (S9).
    max_bytes = settings.ocr_max_image_mb * 1024 * 1024
    buf = bytearray()
    while chunk := file.file.read(65536):
        buf.extend(chunk)
        if len(buf) > max_bytes:
            raise HTTPException(
                status.HTTP_413_CONTENT_TOO_LARGE,
                f"Gambar melebihi {settings.ocr_max_image_mb} MB",
            )
    image_bytes = bytes(buf)
    media_type = detect_image_media_type(image_bytes)
    if media_type is None:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "File harus berupa gambar JPG, PNG, atau WebP",
        )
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


@router.post("/bulk", response_model=BulkResult)
def bulk(
    payload: BulkChange,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> BulkResult:
    """Change the category or account of, or delete, many rows. All or nothing."""
    try:
        count = bulk_change(
            db, user, payload.ids, payload.action, payload.category_id, payload.account_id
        )
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc))
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc))
    return BulkResult(count=count)


@router.get("/{tx_id}/revisions", response_model=list[RevisionOut])
def transaction_revisions(
    tx_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> list[dict]:
    try:
        return list_revisions(db, user, tx_id)
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc))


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
    if tx.source == "adjustment":
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, ADJUSTMENT_LOCKED)

    changes = payload.model_dump(exclude_unset=True)
    _assert_owned(db, Account, changes.get("account_id"), user.id, "Akun")
    _assert_owned(db, Account, changes.get("dest_account_id"), user.id, "Akun tujuan")
    _assert_owned(db, Category, changes.get("category_id"), user.id, "Kategori")

    next_type = changes.get("type", tx.type)
    next_acc = changes.get("account_id", tx.account_id)
    next_dest = changes.get("dest_account_id", tx.dest_account_id)
    if next_type == "transfer":
        if next_acc is None or next_dest is None:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                "Transfer harus punya akun asal dan tujuan",
            )
        if next_acc == next_dest:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                "Akun asal dan tujuan harus beda",
            )
    elif changes.get("dest_account_id") is not None:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Akun tujuan hanya untuk transfer",
        )

    # Clearing the category on an expense/income (or switching type without picking one)
    # falls back to "Lainnya" instead of leaving the row uncategorised.
    explicit_category = "category_id" in changes and changes["category_id"] is not None
    if next_type in ("expense", "income") and "category_id" in changes and changes["category_id"] is None:
        fallback = default_category(db, user.id, next_type)
        if fallback is not None:
            changes["category_id"] = fallback.id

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
        explicit_category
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

