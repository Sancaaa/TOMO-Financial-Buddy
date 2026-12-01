"""Parser input cepat: ubah teks bebas jadi transaksi atau transfer antar akun."""

import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation

from app.services.money import to_whole_rupiah


@dataclass
class ParsedInput:
    amount: int
    type: str  # expense | income
    description: str
    occurred_at: datetime


@dataclass
class ParsedTransfer:
    amount: int
    account_id: int
    dest_account_id: int
    description: str
    occurred_at: datetime
    fee: int = 0
    fee_deducted: bool = False  # True ("potong"): dest gets amount - fee; False ("admin"): src pays amount + fee


@dataclass
class TransferError:
    message: str


_SUFFIX_MULT = {"k": 1_000, "rb": 1_000, "ribu": 1_000, "jt": 1_000_000, "juta": 1_000_000}
_TOKEN_RE = re.compile(
    r"(?:(\+)\s*)?(?:(?:rp|idr)\.?\s*)?(\d[\d.,]*\d|\d)\s*(juta|ribu|jt|rb|k)?(?![a-z\d])",
    re.IGNORECASE,
)
_STRONG_INCOME = (
    "dapet", "dapat", "gaji", "gajian", "transferan", "kiriman", "dikirim", "dikirimin",
    "beasiswa", "bonus", "thr", "cashback", "refund", "honor", "pemasukan", "reimburse",
    "reimburs", "dibayar", "dibayarin", "insentif", "komisi", "dividen", "uangsaku",
    "uang saku", "uang jajan", "saldo masuk",
)
_SOFT_INCOME = ("masuk", "terima", "jual", "bunga", "cair", "untung")
_EXPENSE_VERBS = ("beli", "beliin", "bayar", "byr", "biaya", "ongkir", "admin", "pajak", "cicilan", "tagihan", "sewa")
_FILLER_RE = re.compile(r"^(?:beli|bayar|beliin|byr|buat|untuk|utk|via|pake|pakai)\s+", re.IGNORECASE)
_WEEKDAYS = {"senin": 0, "selasa": 1, "rabu": 2, "kamis": 3, "jumat": 4, "jum'at": 4, "sabtu": 5, "minggu": 6, "ahad": 6}
_ROUND_RE = re.compile(
    r"\b(?:buletin|bulatin|bulatkan|jadi|jd|bayar|tf|fix|total|nominal)\s+"
    r"(?:ke\s+)?(?:(?:rp|idr)\.?\s*)?(\d[\d.,]*\d|\d)\s*(juta|ribu|jt|rb|k)?(?![a-z\d])",
    re.IGNORECASE,
)
_TF_RE = re.compile(r"^(tf|transfer|pindah(?:in)?(?:\s+saldo)?|top\s*up|isi\s+saldo|tarik\s+(?:tunai|atm)|atm|setor\s+(?:tunai|atm))\b", re.IGNORECASE)
_FEE_RE = re.compile(
    r"\b(?:(potong|dipotong|potongan)|(admin|biaya|fee))\s+"
    r"(?:(?:rp|idr)\.?\s*)?(\d[\d.,]*\d|\d)\s*(juta|ribu|jt|rb|k)?(?![a-z\d])",
    re.IGNORECASE,
)


def _amount_value(num_raw: str, suffix: str | None) -> int | None:
    num_raw = num_raw.strip().strip(".,")
    if not num_raw:
        return None
    try:
        if suffix:
            value = Decimal(num_raw.replace(",", ".")) * _SUFFIX_MULT[suffix.lower()]
        else:
            value = Decimal(num_raw.replace(".", "").replace(",", ""))
    except (InvalidOperation, ArithmeticError):
        return None
    return to_whole_rupiah(value)


def _best_amount_match(text: str):
    best = None
    for m in _TOKEN_RE.finditer((text or "").lower()):
        val = _amount_value(m.group(2), m.group(3))
        if val is not None:
            key = (bool(m.group(3)), val)
            if best is None or key > best[0]:
                best = (key, m.start(), m.end(), val, bool(m.group(1)))
    return best


def _tgl(day: int, now: datetime) -> datetime:
    try:
        cand = now.replace(day=day)
    except ValueError:
        return now
    if day > now.day:
        prev_last = now.replace(day=1) - timedelta(days=1)
        try:
            cand = prev_last.replace(day=day)
        except ValueError:
            cand = prev_last
    return cand


def extract_date(text: str, now: datetime) -> tuple[datetime, str]:
    low = text.lower()
    patterns = (
        (r"\b(?:kemarin|kmrn)\s+lusa\b", lambda m: now - timedelta(days=2)),
        (r"\b(\d+)\s+hari\s+(?:yang\s+)?lalu\b", lambda m: now - timedelta(days=int(m.group(1)))),
        (r"\b(?:kemarin|kmrn)\b", lambda m: now - timedelta(days=1)),
        (r"\b(?:hari\s+ini|tadi|barusan|sekarang)\b", lambda m: now),
        (r"\b(?:tgl|tanggal)\s*(\d{1,2})\b", lambda m: _tgl(int(m.group(1)), now)),
        (
            r"\b(senin|selasa|rabu|kamis|jum'?at|sabtu|minggu|ahad)\s+(?:lalu|kemarin|kmrn)\b",
            lambda m: now - timedelta(days=(now.weekday() - _WEEKDAYS[m.group(1)]) % 7 or 7),
        ),
    )
    for pat, fn in patterns:
        m = re.search(pat, low)
        if m:
            return fn(m), (text[: m.start()] + text[m.end() :]).strip()
    return now, text


def _has_word(low: str, words: tuple[str, ...]) -> bool:
    return any(re.search(r"\b" + re.escape(w) + r"\b", low) for w in words)


def _clean_desc(s: str) -> str:
    s = _FILLER_RE.sub("", re.sub(r"\s+", " ", s).strip(" -.,:"))
    return s.strip(" -.,:")


def parse_amount(text: str) -> int | None:
    best = _best_amount_match(text)
    return best[3] if best else None


def parse_quick_input(text: str, now: datetime) -> ParsedInput | None:
    orig = (text or "").strip()
    if not orig:
        return None
    occurred_at, orig = extract_date(orig, now)
    best = _best_amount_match(orig)
    if best is None:
        return None
    _, start, end, amount, has_plus = best
    low = orig.lower()
    is_income = (
        has_plus
        or _has_word(low, _STRONG_INCOME)
        or (_has_word(low, _SOFT_INCOME) and not _has_word(low, _EXPENSE_VERBS))
    )
    return ParsedInput(
        amount=amount,
        type="income" if is_income else "expense",
        description=_clean_desc(orig[:start] + orig[end:]),
        occurred_at=occurred_at,
    )


# --- Account matching & transfers ---------------------------------------------

def _alias_pairs(accounts: list) -> list[tuple[str, object]]:
    pairs = {a.name.strip().lower(): a for a in accounts}
    hits: dict[str, list] = {}
    for a in accounts:
        for tok in re.findall(r"[a-z0-9]+", a.name.lower()):
            if len(tok) >= 2 and tok not in ("bank", "akun", "rekening", "my", "dompet", "kartu"):
                hits.setdefault(tok, []).append(a)
    for tok, accs in hits.items():
        if len(accs) == 1:
            pairs.setdefault(tok, accs[0])
    cash = pairs.get("cash") or next((a for a in accounts if getattr(a, "type", None) == "cash"), None)
    if cash is not None:
        for alias in ("cash", "tunai", "dompet"):
            pairs.setdefault(alias, cash)
    return sorted(pairs.items(), key=lambda kv: len(kv[0]), reverse=True)


def extract_account(text: str, accounts: list) -> tuple[object | None, str]:
    if not text or not accounts:
        return None, text
    for alias, acc in _alias_pairs(accounts):
        m = re.search(
            r"(?:(?<=\s)|^)(?:(?:via|pake|pakai|di)\s+|@)?" + re.escape(alias) + r"(?=$|[\s,.;:!?])",
            text,
            re.IGNORECASE,
        )
        if m:
            rest = re.sub(r"\s+", " ", text[: m.start()] + " " + text[m.end() :]).strip()
            return acc, rest
    return None, text


def parse_transfer_input(
    text: str, accounts: list, now: datetime
) -> ParsedTransfer | TransferError | None:
    orig = (text or "").strip()
    if not orig:
        return None
    occurred_at, rest = extract_date(orig, now)
    lead = _TF_RE.match(rest)
    if not lead:
        return None
    verb = lead.group(1).lower()
    rest = rest[lead.end() :].strip()
    is_topup = verb.startswith(("top", "isi"))
    is_tarik = verb.startswith(("tarik", "atm"))
    is_setor = verb.startswith("setor")

    fee = 0
    fee_deducted = False
    fm = _FEE_RE.search(rest)
    if fm:
        parsed_fee = _amount_value(fm.group(3), fm.group(4))
        if parsed_fee is not None:
            fee = parsed_fee
            fee_deducted = bool(fm.group(1))
            rest = re.sub(r"\s+", " ", rest[: fm.start()] + " " + rest[fm.end() :]).strip()

    best = _best_amount_match(rest)
    if best is None:
        return None if is_topup else TransferError("Nominal transfer belum terbaca. Contoh: <code>tf bca qris 200k</code>")
    _, s, e, amount, _ = best
    if fee_deducted and fee >= amount:
        return TransferError("Potongan harus lebih kecil dari nominal transfer.")
    body = re.sub(r"\s+", " ", rest[:s] + " " + rest[e:]).strip()

    # Collect non-overlapping account matches left-to-right.
    found: list[tuple[int, int, object]] = []
    for alias, acc in _alias_pairs(accounts):
        for m in re.finditer(r"(?:(?<=\s)|^)@?" + re.escape(alias) + r"(?=$|[\s,.;:!?])", body, re.IGNORECASE):
            if not any(not (m.end() <= fs or m.start() >= fe) for fs, fe, _ in found):
                found.append((m.start(), m.end(), acc))
    found.sort(key=lambda item: item[0])

    names = ", ".join(a.name for a in accounts) or "(belum ada akun)"
    if is_tarik or is_setor:
        cash = dict(_alias_pairs(accounts)).get("cash")
        other = next((a for _, _, a in found if cash is None or a.id != cash.id), None)
        if cash is None or other is None:
            return TransferError(f"Sebutkan akun sumber/tujuannya ya.\nAkun aktifmu: {names}.")
        src, dst = (other, cash) if is_tarik else (cash, other)
        return ParsedTransfer(amount, src.id, dst.id, "Tarik tunai" if is_tarik else "Setor tunai", occurred_at, fee, fee_deducted)

    if is_topup and not found:
        return None  # e.g. "topup moblig 20k" -> regular expense

    if len(found) < 2:
        rem = body
        for fs, fe, _ in reversed(found):
            rem = rem[:fs] + " " + rem[fe:]
        unknown = [w.lstrip("@") for w in re.findall(r"@?[a-zA-Z0-9_]+", rem) if w.lower() not in ("dari", "ke", "via", "pake", "pakai", "buat", "untuk", "saldo")]
        if unknown:
            return TransferError(f'Akun "{unknown[0]}" belum ada.\nAkun aktifmu: {names}.')
        return TransferError(f"Sebutkan 2 akun. Contoh: <code>tf bca qris 200k</code>\nAkun aktifmu: {names}.")

    (s0, e0, a0), (s1, e1, a1) = found[0], found[1]
    before, between = body[:s0].strip().lower(), body[e0:s1].strip().lower()
    reversed_order = before.endswith("ke") or between.endswith("dari") or (
        is_topup and not before.endswith("dari") and not between.endswith("ke")
    )
    src, dst = (a1, a0) if reversed_order else (a0, a1)
    if src.id == dst.id:
        return TransferError("Akun asal dan tujuan harus beda.")
    cleaned = re.sub(r"\b(?:dari|ke|via|pake|pakai|->|→)\b", " ", body[:s0] + " " + body[e0:s1] + " " + body[e1:], flags=re.IGNORECASE)
    return ParsedTransfer(amount, src.id, dst.id, _clean_desc(cleaned), occurred_at, fee, fee_deducted)


# --- Receipt caption / reply helpers ------------------------------------------

def extract_explicit_amount(text: str) -> tuple[int | None, str]:
    """Return an explicitly requested amount/rounding override, never auto-rounding."""
    orig = (text or "").strip()
    if not orig:
        return None, ""
    m = _ROUND_RE.search(orig)
    if m:
        val = _amount_value(m.group(1), m.group(2))
        if val is not None:
            rest = re.sub(r"\s+", " ", orig[: m.start()] + " " + orig[m.end() :]).strip(" ,.-")
            return val, rest
    bare = re.fullmatch(r"(?:(?:rp|idr)\.?\s*)?(\d[\d.,]*\d|\d)\s*(juta|ribu|jt|rb|k)?", orig, re.IGNORECASE)
    if bare:
        val = _amount_value(bare.group(1), bare.group(2))
        if val is not None:
            return val, ""
    return None, orig


def has_split_instruction(text: str) -> bool:
    cleaned = re.sub(r"\b(?:via|pake|pakai|dari|ke|di|dan|yang|aja|doang)\b", " ", text, flags=re.IGNORECASE)
    return bool(re.sub(r"[^a-zA-Z0-9]+", " ", cleaned).strip())
