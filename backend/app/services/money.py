"""Money rules (D-25): whole rupiah in integers, one bound, one formatter, one percentage.

Everything that touches an amount goes through here, so the rounding rules live in
one place:
- rounding happens only when a number enters the system (`to_whole_rupiah`);
- every later division rounds DOWN, so the app never promises more than there is.
"""

from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Annotated

from pydantic import Field

# Per-amount cap. The browser reads amounts as JSON numbers, exact only up to
# 2^53 - 1 (about 9.007e15); with 10^15 per amount, a sum of nine maximum-size
# amounts is still exact there. Raising it needs amounts sent as strings (D-25).
MAX_AMOUNT = 10**15

# Pydantic types for request bodies. strict=True: a JSON integer only, so 1.5, "15000"
# and true are rejected with 422 instead of being quietly converted.
Amount = Annotated[int, Field(strict=True, ge=1, le=MAX_AMOUNT)]
# For values that may be zero or negative: account balance, goal contribution.
SignedAmount = Annotated[int, Field(strict=True, ge=-MAX_AMOUNT, le=MAX_AMOUNT)]

_MONTHS_ID = [
    "", "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember",
]


def to_whole_rupiah(value: Decimal | int | float | str | None) -> int | None:
    """Round half up to whole rupiah. None when unreadable or outside 1..MAX_AMOUNT.

    Used by the quick-add parser and by OCR, the two places where an amount is read
    from free input. Half up (1234.5 -> 1235) is what people expect from a price.
    """
    if value is None or isinstance(value, bool):
        return None
    try:
        number = value if isinstance(value, Decimal) else Decimal(str(value))
        if not number.is_finite():
            return None
        rounded = int(number.quantize(Decimal(1), rounding=ROUND_HALF_UP))
    except (InvalidOperation, ValueError, ArithmeticError):
        return None
    return rounded if 1 <= rounded <= MAX_AMOUNT else None


def percent(part: int, whole: int) -> int:
    """`part` as a whole percent of `whole`, rounded down. 0 when `whole` is not positive.

    The magnitude is rounded down and the sign kept, so -33.3% is -33, not -34.
    This is the only percentage calculation; budget, goal and comparison use it.
    """
    if whole <= 0:
        return 0
    magnitude = abs(part) * 100 // whole
    return magnitude if part >= 0 else -magnitude


def rupiah(value: int) -> str:
    """Rp15.000 style. The TypeScript twin is `rupiah()` in web/src/lib/format.ts."""
    return "Rp" + f"{int(value):,}".replace(",", ".")


_MONTHS_SHORT = [
    "", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
]


def range_label(start: date, end: date) -> str:
    """"5 Okt – 4 Nov 2026"; both years when the cycle crosses New Year.

    The TypeScript twin is `periodLabel()` in web/src/lib/format.ts.
    """
    first = f"{start.day} {_MONTHS_SHORT[start.month]}"
    if start.year != end.year:
        first += f" {start.year}"
    return f"{first} – {end.day} {_MONTHS_SHORT[end.month]} {end.year}"


def month_label(period: str) -> str:
    year, mon = period.split("-")
    return f"{_MONTHS_ID[int(mon)]} {year}"
