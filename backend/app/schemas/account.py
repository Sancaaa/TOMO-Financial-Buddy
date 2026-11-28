from typing import Literal

from pydantic import BaseModel, Field

from app.services.money import SignedAmount


class AccountBase(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    type: Literal["cash", "bank", "ewallet"] = "cash"
    balance: SignedAmount = 0


class AccountCreate(AccountBase):
    pass


class AccountUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    type: Literal["cash", "bank", "ewallet"] | None = None
    balance: SignedAmount | None = None


class AccountOut(AccountBase):
    id: int

    model_config = {"from_attributes": True}


class NetWorthOut(BaseModel):
    """Total kekayaan = jumlah saldo semua akun (+ rincian per akun)."""

    total: int
    accounts: list[AccountOut]


class ReconcileChange(BaseModel):
    id: int
    name: str
    before: int
    after: int


class ReconcileOut(BaseModel):
    """Hasil rekonsiliasi: berapa akun dikoreksi + saldo terkini."""

    corrected: int
    changes: list[ReconcileChange]
    accounts: list[AccountOut]
