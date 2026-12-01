from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.schemas.account import AccountBrief, AccountOut
from app.schemas.category import CategoryOut
from app.services.money import Amount


# Every value some code path writes: the web, the bot, OCR, the scheduler, CSV import.
# "adjustment" is a one-sided transfer made by "Sesuaikan saldo" (M17): it moves a balance
# but is neither income nor expense.
Source = Literal["web", "telegram", "ocr", "recurring", "import", "adjustment"]
SortKey = Literal["date_desc", "date_asc", "amount_desc", "amount_asc"]


class TransactionBase(BaseModel):
    amount: Amount
    type: Literal["expense", "income", "transfer"] = "expense"
    category_id: int | None = None
    account_id: int | None = None
    description: str | None = Field(default=None, max_length=255)
    occurred_at: datetime | None = None
    note: str | None = Field(default=None, max_length=2000)


class TransactionCreate(TransactionBase):
    source: Source = "web"
    raw_input: str | None = Field(default=None, max_length=500)
    receipt_id: int | None = None
    dest_account_id: int | None = None


class TransferCreate(BaseModel):
    amount: Amount
    account_id: int
    dest_account_id: int
    fee: int = Field(default=0, ge=0, le=10**15)
    fee_deducted: bool = False
    description: str | None = Field(default=None, max_length=255)
    occurred_at: datetime | None = None
    note: str | None = Field(default=None, max_length=2000)


class TransactionUpdate(BaseModel):
    amount: Amount | None = None
    type: Literal["expense", "income", "transfer"] | None = None
    category_id: int | None = None
    account_id: int | None = None
    dest_account_id: int | None = None
    description: str | None = Field(default=None, max_length=255)
    occurred_at: datetime | None = None
    note: str | None = Field(default=None, max_length=2000)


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
    receipt_id: int | None = None
    note: str | None = None
    category: CategoryOut | None = None
    account: AccountBrief | None = None
    dest_account: AccountBrief | None = None

    model_config = {"from_attributes": True}


class AdjustOut(BaseModel):
    """Result of POST /accounts/{id}/adjust: the account as it is now and the row made."""

    account: AccountOut
    transaction: TransactionOut


class TransactionList(BaseModel):
    items: list[TransactionOut]
    total: int
    limit: int
    offset: int
    # Sums over every row the filter matches, not just this page (M16).
    total_in: int
    total_out: int
    net: int


class TransactionQuick(BaseModel):
    text: str = Field(min_length=1, max_length=255)
    account_id: int | None = None


class QuickPreviewIn(BaseModel):
    # Bounded because this is called on every pause while the user types (D-42).
    text: str = Field(max_length=255)
    account_id: int | None = None


class QuickBatchIn(BaseModel):
    lines: list[str] = Field(min_length=1, max_length=100)
    account_id: int | None = None

    @model_validator(mode="after")
    def _line_length(self):
        if any(len(line) > 255 for line in self.lines):
            raise ValueError("Satu baris maksimal 255 karakter")
        return self


class QuickPreview(BaseModel):
    """What POST /transactions/quick would save for this text. Nothing is saved."""

    readable: bool
    amount: int | None = None
    type: Literal["expense", "income", "transfer"] | None = None
    description: str | None = None
    occurred_at: datetime | None = None
    category: CategoryOut | None = None
    account: AccountBrief | None = None
    dest_account: AccountBrief | None = None
    fee: int = 0
    fee_deducted: bool = False
    error: str | None = None

    model_config = {"from_attributes": True}


class QuickBatchItem(QuickPreview):
    line: str


class QuickBatchOut(BaseModel):
    items: list[QuickBatchItem]


class BatchCreate(BaseModel):
    items: list[TransactionCreate] = Field(min_length=1, max_length=100)


class BulkChange(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=200)
    action: Literal["set_category", "set_account", "delete"]
    category_id: int | None = None
    account_id: int | None = None

    @model_validator(mode="after")
    def _check(self):
        if len(set(self.ids)) != len(self.ids):
            raise ValueError("Daftar transaksi tidak boleh ada yang dobel")
        # null is a valid category (clears it), so presence is told from absence
        if self.action == "set_category" and "category_id" not in self.model_fields_set:
            raise ValueError("category_id wajib diisi (boleh null untuk mengosongkan)")
        if self.action == "set_account" and self.account_id is None:
            raise ValueError("account_id wajib diisi")
        return self


class BulkResult(BaseModel):
    count: int


class RevisionOld(BaseModel):
    amount: int | None = None
    type: str | None = None
    category_id: int | None = None
    account_id: int | None = None
    dest_account_id: int | None = None
    description: str | None = None
    note: str | None = None
    occurred_at: str | None = None


class RevisionOut(BaseModel):
    id: int
    action: str
    changed_at: datetime
    source: str
    old: RevisionOld
