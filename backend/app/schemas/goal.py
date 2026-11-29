from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.services.money import MAX_AMOUNT, Amount, SignedAmount

GoalKind = Literal["tabungan", "sisihan"]


class GoalCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    target_amount: Amount
    saved_amount: int = Field(default=0, strict=True, ge=0, le=MAX_AMOUNT)
    target_date: date | None = None
    account_id: int | None = None  # akun tabungan (opsional)
    kind: GoalKind = "tabungan"
    priority: int = Field(default=2, ge=1, le=3)  # 1 tinggi, 2 sedang, 3 rendah
    icon: str | None = Field(default=None, max_length=16)
    # default: held back from "sisa aman" for a dana sisihan, not for a plain tabungan
    reserve_in_safe: bool | None = None


class GoalUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    target_amount: Amount | None = None
    target_date: date | None = None
    account_id: int | None = None  # set/ganti/kosongkan akun tabungan
    kind: GoalKind | None = None
    priority: int | None = Field(default=None, ge=1, le=3)
    icon: str | None = Field(default=None, max_length=16)
    reserve_in_safe: bool | None = None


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
    kind: GoalKind
    priority: int
    icon: str | None
    reserve_in_safe: bool
    remaining: int  # max(0, target - saved)
    periods_left: int | None  # cycles from the running one through the target date's
    need_per_period: int | None
    pace: int | None  # average net deposit of the last complete periods; null when none / <= 0
    eta_period: str | None  # YYYY-MM of the estimated period
    eta_label: str | None  # "Maret 2027"
    deposited_this_period: int


class GoalDepositOut(BaseModel):
    id: int
    amount: int  # positive = deposit, negative = withdrawal
    occurred_at: datetime
    transaction_id: int | None

    model_config = {"from_attributes": True}
