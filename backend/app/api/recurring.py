from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.clock import now_local
from app.core.database import get_db
from app.models import Account, Category, RecurringTx, User
from app.schemas.recurring import (
    RecurringCreate,
    RecurringOut,
    RecurringUpdate,
    UpcomingOut,
    check_schedule,
)
from app.services.recurring import (
    first_run_for,
    next_after,
    numbered_occurrences,
    payments_total,
)
from app.services.transactions import default_category

router = APIRouter(
    prefix="/recurring", tags=["recurring"], dependencies=[Depends(get_current_user)]
)


def _assert_owned(db: Session, model, obj_id: int | None, user_id: int, label: str) -> None:
    if obj_id is None:
        return
    obj = db.get(model, obj_id)
    if obj is None or obj.user_id != user_id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"{label} tidak ditemukan")


def _to_out(r: RecurringTx) -> RecurringOut:
    out = RecurringOut.model_validate(r)
    total = payments_total(r)
    out.is_installment = total is not None
    out.payments_total = total
    if total is not None:
        out.payments_left = max(total - r.runs_done, 0)
        out.remaining_amount = r.amount * out.payments_left
    return out


def _tidy(data: dict, frequency: str) -> None:
    """Keep only the fields the frequency uses, so stale schedule values never linger."""
    if frequency != "weekly":
        data["weekday"] = None
    if frequency != "yearly":
        data["month"] = None
    if frequency != "interval":
        data["interval_days"] = None


def _422(message: str) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, message)


@router.get("", response_model=list[RecurringOut])
def list_recurring(
    db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> list[RecurringOut]:
    rows = db.scalars(
        select(RecurringTx)
        .where(RecurringTx.user_id == user.id)
        .order_by(RecurringTx.day_of_month)
    ).all()
    return [_to_out(r) for r in rows]


@router.get("/upcoming", response_model=list[UpcomingOut])
def upcoming(
    days: Annotated[int, Query(ge=1, le=120)] = 30,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[UpcomingOut]:
    """The bill calendar: every payment from today to today + `days`, by date."""
    today = now_local().date()
    end = today + timedelta(days=days)
    items = db.scalars(
        select(RecurringTx).where(RecurringTx.user_id == user.id, RecurringTx.active.is_(True))
    ).all()
    rows: list[UpcomingOut] = []
    for r in items:
        total = payments_total(r)
        for number, d in numbered_occurrences(r, today, end):
            rows.append(
                UpcomingOut(
                    date=d,
                    recurring_id=r.id,
                    description=r.description,
                    amount=r.amount,
                    type=r.type,
                    category_id=r.category_id,
                    account_id=r.account_id,
                    installment=f"ke-{number} dari {total}" if total is not None else None,
                )
            )
    rows.sort(key=lambda x: (x.date, x.recurring_id))
    return rows


@router.post("", response_model=RecurringOut, status_code=status.HTTP_201_CREATED)
def create_recurring(
    payload: RecurringCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> RecurringOut:
    data = payload.model_dump()
    start_date = data.pop("start_date", None)
    _assert_owned(db, Account, data.get("account_id"), user.id, "Akun")
    _assert_owned(db, Category, data.get("category_id"), user.id, "Kategori")
    if data.get("category_id") is None:
        fallback = default_category(db, user.id, data["type"])
        if fallback is not None:
            data["category_id"] = fallback.id
    _tidy(data, payload.frequency)
    first = first_run_for(
        payload.frequency,
        now_local().date(),
        payload.day_of_month,
        data["weekday"],
        data["month"],
        data["interval_days"],
        start_date,
    )
    if payload.end_date is not None and payload.end_date < first:
        raise _422("Tanggal berakhir harus setelah pembayaran pertama")
    r = RecurringTx(user_id=user.id, **data, next_run=first)
    db.add(r)
    db.commit()
    db.refresh(r)
    return _to_out(r)


@router.patch("/{rid}", response_model=RecurringOut)
def update_recurring(
    rid: int,
    payload: RecurringUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> RecurringOut:
    r = db.get(RecurringTx, rid)
    if r is None or r.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Recurring tidak ditemukan")
    data = payload.model_dump(exclude_unset=True)
    start_date = data.pop("start_date", None)
    for key in ("frequency", "day_of_month", "amount", "type", "active"):
        if key in data and data[key] is None:  # these columns are NOT NULL
            raise _422("Isian tidak boleh dikosongkan")
    _assert_owned(db, Account, data.get("account_id"), user.id, "Akun")
    _assert_owned(db, Category, data.get("category_id"), user.id, "Kategori")
    if "category_id" in data and data["category_id"] is None:
        fallback = default_category(db, user.id, data.get("type", r.type))
        if fallback is not None:
            data["category_id"] = fallback.id

    # validate the merged result: a PATCH may send only one of the tied fields
    merged = {
        k: data.get(k, getattr(r, k))
        for k in ("frequency", "weekday", "month", "interval_days", "ends_after", "end_date")
    }
    try:
        check_schedule(**merged)
    except ValueError as exc:
        raise _422(str(exc))
    if "ends_after" in data and merged["ends_after"] is not None and (
        merged["ends_after"] <= r.runs_done
    ):
        raise _422(f"Jumlah pembayaran harus lebih dari yang sudah dibayar ({r.runs_done})")
    old = (r.frequency, r.weekday, r.month, r.day_of_month, r.interval_days)
    _tidy(data, merged["frequency"])
    for field, value in data.items():
        setattr(r, field, value)

    if (r.frequency, r.weekday, r.month, r.day_of_month, r.interval_days) != old or start_date is not None:
        if r.frequency == "monthly" and old[0] == "monthly" and r.last_run is not None and start_date is None:
            r.next_run = next_after(r, r.last_run)  # as before: from the last payment
        else:
            r.next_run = first_run_for(
                r.frequency,
                now_local().date(),
                r.day_of_month,
                r.weekday,
                r.month,
                r.interval_days,
                start_date,
            )
    db.commit()
    db.refresh(r)
    return _to_out(r)


@router.delete("/{rid}", status_code=status.HTTP_204_NO_CONTENT)
def delete_recurring(
    rid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> None:
    r = db.get(RecurringTx, rid)
    if r is None or r.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Recurring tidak ditemukan")
    db.delete(r)
    db.commit()
