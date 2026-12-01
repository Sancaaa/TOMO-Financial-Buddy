from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.services.money import SignedAmount


class AccountCreate(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    type: Literal["cash", "bank", "ewallet"] = "cash"
    # The starting balance: stored as `opening_balance` (D-26).
    balance: SignedAmount = 0


class AccountUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    type: Literal["cash", "bank", "ewallet"] | None = None
    # The balance the user wants to see now; the server derives the opening balance.
    balance: SignedAmount | None = None
    # true archives (history kept, gone from the pickers), false brings it back (FR-6.6)
    archived: bool | None = None


class AccountAdjust(BaseModel):
    """"Sesuaikan saldo": the balance the user wants to see now (FR-6.7)."""

    balance: SignedAmount
    note: str | None = Field(default=None, max_length=2000)
    occurred_at: datetime | None = None


class AccountBrief(BaseModel):
    """The account inside a TransactionOut: no balance, so no extra query per row."""

    id: int
    name: str
    type: str

    model_config = {"from_attributes": True}


class AccountOut(AccountBrief):
    balance: int  # computed from transactions (services/ledger.py), never stored
    archived: bool = False


class NetWorthOut(BaseModel):
    """Total kekayaan = jumlah saldo semua akun (+ rincian per akun)."""

    total: int
    accounts: list[AccountOut]


class DefaultAccountIn(BaseModel):
    account_id: int


class TrendEntry(BaseModel):
    month: str
    label: str
    expense: int
    income: int = 0


class AccountOverview(BaseModel):
    id: int
    name: str
    type: str
    archived: bool
    can_delete: bool = False
    balance: int
    income: int
    expense: int
    net: int
    share_pct: int
    income_share_pct: int = 0
    balance_share_pct: int = 0
    burn_per_day: int
    net_burn_per_day: int
    days_left: int | None
    usual_expense: int | None = None
    usual_delta_pct: int | None = None
    trend: list[TrendEntry]
    saldo: list[int]


class Unassigned(BaseModel):
    """Rows with no account (a deleted account leaves them so), kept so the sums add up."""

    income: int
    expense: int


class OverviewOut(BaseModel):
    month: str
    label: str
    start: date
    end: date
    days_elapsed: int
    total_balance: int
    positive_balance_total: int = 0
    total_in: int
    total_out: int
    net: int
    periods_with_data: int
    usual_periods: int = 0
    accounts: list[AccountOverview]
    unassigned: Unassigned | None


class PatternCategory(BaseModel):
    category_id: int | None
    name: str
    expense: int
    share_pct: int


class OtherCategories(BaseModel):
    count: int
    expense: int


class SmallExpenses(BaseModel):
    threshold: int
    count: int
    expense: int
    share_pct: int
    total_count: int


class WeekTotal(BaseModel):
    start: date
    income: int
    expense: int


class PatternOut(BaseModel):
    account: AccountOut
    can_delete: bool = False
    period_balance: int
    income: int
    expense: int
    month: str
    label: str
    start: date
    end: date
    weekday: list[int]  # Senin..Minggu
    cycle_day: list[int]
    top_categories: list[PatternCategory]
    other_categories: OtherCategories
    small: SmallExpenses
    weeks: list[WeekTotal]
    trend: list[TrendEntry]
    saldo: list[int]
