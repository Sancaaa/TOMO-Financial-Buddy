from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import PeriodQuery, get_current_user
from app.core.database import get_db
from app.models import Account, User
from app.schemas.account import (
    AccountAdjust,
    AccountCreate,
    AccountOut,
    AccountUpdate,
    DefaultAccountIn,
    NetWorthOut,
    OverviewOut,
    PatternOut,
)
from app.schemas.transaction import AdjustOut
from app.services.accounts import (
    DEFAULT_SMALL,
    account_overview,
    account_pattern,
    adjust_balance,
    has_rows,
)
from app.services.ledger import account_balance, account_balances
from app.services.money import MAX_AMOUNT
from app.services.transactions import set_default_account

router = APIRouter(
    prefix="/accounts", tags=["accounts"], dependencies=[Depends(get_current_user)]
)


def _out(account: Account, balance: int) -> AccountOut:
    return AccountOut(
        id=account.id, name=account.name, type=account.type, balance=balance,
        archived=account.archived_at is not None,
    )


def _owned(db: Session, account_id: int, user: User) -> Account:
    account = db.get(Account, account_id)
    if account is None or account.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Akun tidak ditemukan")
    return account


def _list_out(db: Session, user_id: int, include_archived: bool = False) -> list[AccountOut]:
    stmt = select(Account).where(Account.user_id == user_id)
    if not include_archived:
        stmt = stmt.where(Account.archived_at.is_(None))
    # archived last, so a list that includes them still starts with the live accounts
    accounts = db.scalars(stmt.order_by(Account.archived_at.is_not(None), Account.name)).all()
    balances = account_balances(db, user_id)
    return [_out(a, balances.get(a.id, 0)) for a in accounts]


@router.get("", response_model=list[AccountOut])
def list_accounts(
    include_archived: bool = False,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[AccountOut]:
    return _list_out(db, user.id, include_archived)


@router.get("/net-worth", response_model=NetWorthOut)
def net_worth(
    db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> NetWorthOut:
    """Total kekayaan bersih = jumlah saldo semua akun.

    Transfer & tabungan-goal adalah perpindahan antar akun (net nol), jadi jumlah
    ini mencerminkan uang riil yang dimiliki. Akun yang diarsipkan tetap dihitung:
    uangnya masih ada.
    """
    accounts = _list_out(db, user.id, include_archived=True)
    return NetWorthOut(total=sum(a.balance for a in accounts), accounts=accounts)


@router.get("/overview", response_model=OverviewOut)
def overview(
    month: PeriodQuery = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Per account for one period: in, out, share, burn, trend and saldo per day (FR-4.16)."""
    return account_overview(db, user, month)


@router.get("/{account_id}/pattern", response_model=PatternOut)
def pattern(
    account_id: int,
    month: PeriodQuery = None,
    small: Annotated[int, Query(ge=1, le=MAX_AMOUNT)] = DEFAULT_SMALL,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    """Weekday, cycle-day, category and small-expense pattern of one account (FR-4.16)."""
    return account_pattern(db, user, _owned(db, account_id, user), month, small)


@router.post("", response_model=AccountOut, status_code=status.HTTP_201_CREATED)
def create_account(
    payload: AccountCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> AccountOut:
    # The typed balance is the starting point; transactions move it from there.
    account = Account(
        user_id=user.id, name=payload.name, type=payload.type,
        opening_balance=payload.balance,
    )
    db.add(account)
    db.commit()
    db.refresh(account)
    return _out(account, account.opening_balance)


@router.put("/default", status_code=status.HTTP_204_NO_CONTENT)
def put_default_account(
    payload: DefaultAccountIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> None:
    """The account quick add and the bot use when none is named (FR-6.8)."""
    try:
        set_default_account(db, user, payload.account_id)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc))


@router.post(
    "/{account_id}/adjust", response_model=AdjustOut, status_code=status.HTTP_201_CREATED
)
def adjust(
    account_id: int,
    payload: AccountAdjust,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> AdjustOut:
    """"Sesuaikan saldo": record an adjustment row so the balance equals `balance` (FR-6.7)."""
    account = _owned(db, account_id, user)
    try:
        tx = adjust_balance(db, user, account, payload.balance, payload.note, payload.occurred_at)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc))
    return AdjustOut(
        account=_out(account, account_balance(db, user.id, account.id)), transaction=tx
    )


@router.patch("/{account_id}", response_model=AccountOut)
def update_account(
    account_id: int,
    payload: AccountUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> AccountOut:
    account = _owned(db, account_id, user)
    data = payload.model_dump(exclude_unset=True)
    if data.get("name") is not None:
        account.name = data["name"]
    if data.get("type") is not None:
        account.type = data["type"]
    if data.get("archived") is not None:
        account.archived_at = datetime.now(timezone.utc) if data["archived"] else None
    db.commit()
    # A new balance is an adjustment row, not a silent move of the opening balance (M17).
    # Sending the balance it already has is a no-op here, so a rename that carries the
    # form's balance along does not fail.
    current = account_balance(db, user.id, account.id)
    if data.get("balance") is not None and data["balance"] != current:
        try:
            adjust_balance(db, user, account, data["balance"])
        except ValueError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc))
        current = data["balance"]
    db.refresh(account)
    return _out(account, current)


@router.delete("/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(
    account_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> None:
    account = _owned(db, account_id, user)
    # Deleting would leave rows without an account and break the per-account totals,
    # so only an account with no history can go; the others are archived (FR-6.6).
    if has_rows(db, user.id, account.id):
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Akun ini masih punya transaksi. Arsipkan saja ya."
        )
    db.delete(account)
    db.commit()
