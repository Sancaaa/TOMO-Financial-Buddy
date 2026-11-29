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


class AccountBrief(BaseModel):
    """The account inside a TransactionOut: no balance, so no extra query per row."""

    id: int
    name: str
    type: str

    model_config = {"from_attributes": True}


class AccountOut(AccountBrief):
    balance: int  # computed from transactions (services/ledger.py), never stored


class NetWorthOut(BaseModel):
    """Total kekayaan = jumlah saldo semua akun (+ rincian per akun)."""

    total: int
    accounts: list[AccountOut]


class DefaultAccountIn(BaseModel):
    account_id: int
