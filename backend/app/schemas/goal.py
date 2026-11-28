from datetime import date
from pydantic import BaseModel, Field

from app.services.money import MAX_AMOUNT, Amount, SignedAmount


class GoalCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    target_amount: Amount
    saved_amount: int = Field(default=0, strict=True, ge=0, le=MAX_AMOUNT)
    target_date: date | None = None
    account_id: int | None = None  # akun tabungan (opsional)


class GoalUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    target_amount: Amount | None = None
    target_date: date | None = None
    account_id: int | None = None  # set/ganti/kosongkan akun tabungan


class GoalContribute(BaseModel):
    amount: SignedAmount  # boleh negatif untuk menarik
    from_account_id: int | None = None  # akun sumber (untuk pindah uang riil)


class GoalOut(BaseModel):
    id: int
    name: str
    target_amount: int
    saved_amount: int
    target_date: date | None
    account_id: int | None
    pct: int
    achieved: bool
