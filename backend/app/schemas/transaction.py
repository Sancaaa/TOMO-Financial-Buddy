from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.account import AccountBrief
from app.schemas.category import CategoryOut
from app.services.money import Amount


class TransactionBase(BaseModel):
    amount: Amount
    type: Literal["expense", "income", "transfer"] = "expense"
    category_id: int | None = None
    account_id: int | None = None
    description: str | None = Field(default=None, max_length=255)
    occurred_at: datetime | None = None


class TransactionCreate(TransactionBase):
    source: str = "web"
    raw_input: str | None = None
    receipt_id: int | None = None
    dest_account_id: int | None = None


class TransferCreate(BaseModel):
    amount: Amount
    account_id: int
    dest_account_id: int
    description: str | None = Field(default=None, max_length=255)
    occurred_at: datetime | None = None


class TransactionUpdate(BaseModel):
    amount: Amount | None = None
    type: Literal["expense", "income", "transfer"] | None = None
    category_id: int | None = None
    account_id: int | None = None
    description: str | None = Field(default=None, max_length=255)
    occurred_at: datetime | None = None


class TransactionOut(BaseModel):
    id: int
    amount: int
    type: str
    category_id: int | None
    account_id: int | None
    description: str | None
    occurred_at: datetime
    source: str
    created_at: datetime
    dest_account_id: int | None = None
    category: CategoryOut | None = None
    account: AccountBrief | None = None
    dest_account: AccountBrief | None = None

    model_config = {"from_attributes": True}


class TransactionList(BaseModel):
    items: list[TransactionOut]
    total: int
    limit: int
    offset: int


class TransactionQuick(BaseModel):
    text: str = Field(min_length=1)


class QuickPreviewIn(BaseModel):
    # Bounded because this is called on every pause while the user types (D-42).
    text: str = Field(max_length=255)


class QuickPreview(BaseModel):
    """What POST /transactions/quick would save for this text. Nothing is saved."""

    readable: bool
    amount: int | None = None
    type: Literal["expense", "income"] | None = None
    description: str | None = None
    occurred_at: datetime | None = None
    category: CategoryOut | None = None
    account: AccountBrief | None = None

    model_config = {"from_attributes": True}
