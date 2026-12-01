"""Alur OCR struk: simpan foto, ekstrak via LLM, bangun draft transaksi.

Dipakai bersama oleh endpoint web (`/transactions/ocr`) dan bot Telegram.
"""

import logging
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy.orm import Session

from app.core.clock import now_local
from app.models import Receipt
from app.services import ocr as ocr_service
from app.services.categorizer import suggest_category
from app.services.money import rupiah
from app.services.storage import save_receipt

log = logging.getLogger("receipts")


@dataclass
class Draft:
    amount: int
    type: str
    category_id: int | None
    category_name: str | None
    description: str | None
    occurred_at: datetime
    note: str | None = None


def process_receipt(
    db: Session, image_bytes: bytes, user_id: int, media_type: str = "image/jpeg"
) -> tuple[Receipt, ocr_service.ReceiptExtraction | None]:
    """Simpan foto + jalankan OCR. Kembalikan (receipt, extraction|None)."""
    path = save_receipt(image_bytes, media_type)
    receipt = Receipt(user_id=user_id, file_path=path, ocr_status="pending")
    db.add(receipt)
    db.flush()

    extraction: ocr_service.ReceiptExtraction | None = None
    try:
        extraction = ocr_service.extract_receipt(image_bytes, media_type)
        receipt.ocr_raw = extraction.raw
        receipt.merchant = extraction.merchant
        receipt.total = extraction.total
        receipt.occurred_at = extraction.occurred_at
        receipt.ocr_status = (
            "done" if extraction.is_receipt and extraction.total is not None else "failed"
        )
    except Exception:
        log.exception("OCR gagal untuk receipt %s", receipt.id)
        receipt.ocr_status = "failed"

    db.commit()
    db.refresh(receipt)
    if receipt.ocr_status != "done":
        extraction = None
    return receipt, extraction


def _items_note(items: list[ocr_service.ReceiptItem]) -> str | None:
    if not items:
        return None
    parts = [f"{i.name} {rupiah(i.price)}" if i.price is not None else i.name for i in items[:6]]
    extra = f" (+{len(items) - 6} lainnya)" if len(items) > 6 else ""
    return "Item: " + ", ".join(parts) + extra


def format_split_note(
    receipt_total: int | None, detail: str | None = None, *, rounded: bool = False
) -> str | None:
    parts = [p for p in (f"Bagianku: {detail}" if detail else None, "dibulatkan" if rounded else None) if p]
    body = " · ".join(parts)
    if receipt_total is not None:
        return f"{body} (struk {rupiah(receipt_total)})" if body else f"Struk {rupiah(receipt_total)}"
    return body or None


def build_draft(
    db: Session, extraction: ocr_service.ReceiptExtraction, user_id: int
) -> Draft:
    """Rakit draft transaksi dari hasil ekstraksi, plus tebakan kategori & catatan item."""
    item_text = " ".join(i.name for i in extraction.items)
    hint = " ".join(filter(None, [extraction.merchant, extraction.category_hint, item_text]))
    category = suggest_category(db, hint, "expense", user_id)
    return Draft(
        amount=extraction.total,
        type="expense",
        category_id=category.id if category else None,
        category_name=category.name if category else None,
        description=extraction.merchant or "Struk",
        occurred_at=extraction.occurred_at or now_local(),
        note=_items_note(extraction.items),
    )
