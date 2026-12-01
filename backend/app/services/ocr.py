"""Ekstraksi struk/screenshot pembayaran memakai LLM Vision (Google Gemini).

Kirim gambar, terima JSON terstruktur berisi merchant, total, tanggal, item, dan
petunjuk kategori. Split bill (caption/reply) dihitung terpisah dari JSON hasil OCR
(`resolve_split_from_raw`) agar alur ekstraksi tetap satu jalur.
"""

import json
import logging
import re
from dataclasses import dataclass, field
from datetime import datetime, time

from app.core.clock import LOCAL_TZ
from app.core.config import settings
from app.services.money import to_whole_rupiah

log = logging.getLogger("ocr")


@dataclass
class ReceiptItem:
    name: str
    qty: float | None
    price: int | None


@dataclass
class ReceiptExtraction:
    merchant: str | None
    total: int | None  # whole rupiah, 1..10^15; None means "not readable" (D-25)
    occurred_at: datetime | None
    currency: str
    category_hint: str | None
    items: list[ReceiptItem] = field(default_factory=list)
    is_receipt: bool = False
    confidence: float = 0.0
    raw: dict = field(default_factory=dict)


_PROMPT = (
    "Ekstrak data dari gambar ini. Bisa berupa struk belanja Indonesia "
    "(Indomaret, Alfamart, GoFood, warung) atau screenshot pembayaran "
    "(GoPay, OVO, DANA, m-banking). Balas HANYA dengan JSON, bentuk persis:\n"
    '{"merchant": string|null, "date": "YYYY-MM-DD"|null, "total": number|null, '
    '"currency": string, "category_hint": string|null, '
    '"items": [{"name": string, "qty": number|null, "price": number|null}], '
    '"is_receipt": boolean, "confidence": number}\n'
    "Aturan:\n"
    "- total: jumlah akhir yang dibayar sebagai angka murni, tanpa titik ribuan "
    "(mis. 32000, bukan 32.000).\n"
    "- date: tanggal pada struk (YYYY-MM-DD) bila ada, selain itu null.\n"
    "- merchant: nama toko/penerima.\n"
    "- items: daftar barang bila terlihat; array kosong bila tidak.\n"
    "- category_hint: tebakan kategori singkat (mis. Makan, Transport).\n"
    "- is_receipt: false jika gambar bukan struk/bukti bayar.\n"
    "- confidence: keyakinan 0..1.\n"
    "Jika suatu nilai tidak terbaca, kembalikan null (jangan mengarang)."
)

_SPLIT_PROMPT = (
    "Data JSON hasil OCR struk:\n{raw_json}\n\n"
    'Catatan split bill user: "{instruction}"\n'
    "Hitung bagian user dan balas HANYA JSON:\n"
    '{{"user_share": number|null, "user_items": [string], "split_note": string|null}}\n'
    "Aturan: ikutkan proporsi pajak/PB1/service/diskon jika ada di struk; "
    "JANGAN bulatkan ke ribuan/lima ribuan kecuali diminta eksplisit (kembalikan rupiah pas)."
)

_EVEN_SPLIT_RE = re.compile(r"^(?:bagi|split|patungan)\s+(\d{1,2})$", re.IGNORECASE)


def extract_receipt(image_bytes: bytes, media_type: str = "image/jpeg") -> ReceiptExtraction:
    return _parse(_call_vision(image_bytes, media_type))


def resolve_split_from_raw(
    raw: dict, total: int | None, instruction: str
) -> tuple[int | None, list[str], str | None]:
    """Compute exact user share from stored OCR JSON. Equal splits ('bagi N') use integer math."""
    clean = (instruction or "").strip()
    if not clean:
        return None, [], None
    m = _EVEN_SPLIT_RE.match(clean)
    if m and total is not None and int(m.group(1)) >= 2:
        n = int(m.group(1))
        return total // n, [], f"Bagi {n}"
    data = _call_text_split(raw, clean)
    share = to_whole_rupiah(data.get("user_share"))
    items = [str(x).strip() for x in (data.get("user_items") or []) if str(x).strip()]
    note = (str(data.get("split_note")).strip() or None) if data.get("split_note") else None
    return share, items, note


def _gemini_json(contents: list) -> dict:
    from google import genai
    from google.genai import types

    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY belum diset")
    client = genai.Client(api_key=settings.gemini_api_key)
    resp = client.models.generate_content(
        model=settings.ocr_model,
        contents=contents,
        config=types.GenerateContentConfig(response_mime_type="application/json", temperature=0),
    )
    if not resp.text:
        raise RuntimeError("respons OCR kosong")
    return json.loads(resp.text)


def _call_vision(image_bytes: bytes, media_type: str) -> dict:
    from google.genai import types

    return _gemini_json([types.Part.from_bytes(data=image_bytes, mime_type=media_type), _PROMPT])


def _call_text_split(raw: dict, instruction: str) -> dict:
    prompt = _SPLIT_PROMPT.format(
        raw_json=json.dumps(raw, ensure_ascii=False),
        instruction=instruction.replace('"', "'"),
    )
    return _gemini_json([prompt])


def _to_qty(value) -> float | None:
    try:
        qty = float(value)
    except (TypeError, ValueError):
        return None
    return qty if qty == qty and abs(qty) != float("inf") else None


def _to_datetime(value) -> datetime | None:
    if not value:
        return None
    try:
        d = datetime.strptime(str(value)[:10], "%Y-%m-%d").date()
    except ValueError:
        return None
    return datetime.combine(d, time(12, 0), tzinfo=LOCAL_TZ)


def _parse(data: dict) -> ReceiptExtraction:
    items = [
        ReceiptItem(
            name=str(it.get("name", "")).strip(),
            qty=_to_qty(it.get("qty")),
            price=to_whole_rupiah(it.get("price")),
        )
        for it in (data.get("items") or [])
        if it.get("name")
    ]
    return ReceiptExtraction(
        merchant=(data.get("merchant") or None),
        total=to_whole_rupiah(data.get("total")),
        occurred_at=_to_datetime(data.get("date")),
        currency=data.get("currency") or "IDR",
        category_hint=(data.get("category_hint") or None),
        items=items,
        is_receipt=bool(data.get("is_receipt", False)),
        confidence=float(data.get("confidence") or 0.0),
        raw=data,
    )
