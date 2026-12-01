from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.services.money import Amount

Frequency = Literal["weekly", "monthly", "yearly", "interval"]


def check_schedule(
    frequency: str,
    weekday: int | None,
    month: int | None,
    ends_after: int | None,
    end_date: date | None,
    interval_days: int | None = None,
) -> None:
    """The rules that tie the schedule fields together. ValueError carries a 422 message."""
    if frequency == "weekly" and weekday is None:
        raise ValueError("Pilih hari untuk tagihan mingguan")
    if frequency == "yearly" and month is None:
        raise ValueError("Pilih bulan untuk tagihan tahunan")
    if frequency == "interval" and interval_days is None:
        raise ValueError("Isi jarak hari untuk tagihan berkala (mis. 28)")
    if ends_after is not None and end_date is not None:
        raise ValueError(
            "Pilih salah satu: jumlah pembayaran atau tanggal berakhir, bukan keduanya"
        )


class RecurringBase(BaseModel):
    amount: Amount
    type: Literal["expense", "income"] = "expense"
    category_id: int | None = None
    account_id: int | None = None
    description: str | None = Field(default=None, max_length=255)
    frequency: Frequency = "monthly"
    weekday: int | None = Field(default=None, ge=0, le=6)  # 0 = Senin ... 6 = Minggu
    month: int | None = Field(default=None, ge=1, le=12)
    interval_days: int | None = Field(default=None, ge=1, le=365)
    # the day of a monthly or yearly item; weekly and interval items ignore it
    day_of_month: int = Field(default=1, ge=1, le=28)
    ends_after: int | None = Field(default=None, ge=1, le=600)
    end_date: date | None = None


class RecurringCreate(RecurringBase):
    # Optional anchor date for "interval" items (e.g. bought 1 Dec every 28 days -> 29 Dec)
    start_date: date | None = None

    @model_validator(mode="after")
    def _schedule(self):
        check_schedule(
            self.frequency, self.weekday, self.month, self.ends_after, self.end_date, self.interval_days
        )
        return self


class RecurringUpdate(BaseModel):
    amount: Amount | None = None
    type: Literal["expense", "income"] | None = None
    category_id: int | None = None
    account_id: int | None = None
    description: str | None = Field(default=None, max_length=255)
    frequency: Frequency | None = None
    weekday: int | None = Field(default=None, ge=0, le=6)
    month: int | None = Field(default=None, ge=1, le=12)
    interval_days: int | None = Field(default=None, ge=1, le=365)
    day_of_month: int | None = Field(default=None, ge=1, le=28)
    start_date: date | None = None
    ends_after: int | None = Field(default=None, ge=1, le=600)
    end_date: date | None = None
    active: bool | None = None


class RecurringOut(RecurringBase):
    id: int
    active: bool
    next_run: date
    last_run: date | None
    runs_done: int = 0
    is_installment: bool = False
    payments_total: int | None = None  # null when it never ends
    payments_left: int | None = None
    remaining_amount: int | None = None  # amount x payments_left; null when open-ended

    model_config = {"from_attributes": True}


class UpcomingOut(BaseModel):
    date: date
    recurring_id: int
    description: str | None
    amount: int
    type: Literal["expense", "income"]
    category_id: int | None
    account_id: int | None
    installment: str | None  # "ke-3 dari 12" for an installment
