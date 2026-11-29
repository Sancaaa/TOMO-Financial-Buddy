from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models import Account, User
from app.schemas.account import AccountCreate, AccountOut, AccountUpdate, NetWorthOut
from app.schemas.account import DefaultAccountIn
from app.services.ledger import account_balance, account_balances
from app.services.transactions import set_default_account

router = APIRouter(
    prefix="/accounts", tags=["accounts"], dependencies=[Depends(get_current_user)]
)


def _out(account: Account, balance: int) -> AccountOut:
    return AccountOut(id=account.id, name=account.name, type=account.type, balance=balance)


def _list_out(db: Session, user_id: int) -> list[AccountOut]:
    accounts = db.scalars(
        select(Account).where(Account.user_id == user_id).order_by(Account.name)
    ).all()
    balances = account_balances(db, user_id)
    return [_out(a, balances.get(a.id, 0)) for a in accounts]


@router.get("", response_model=list[AccountOut])
def list_accounts(
    db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> list[AccountOut]:
    return _list_out(db, user.id)


@router.get("/net-worth", response_model=NetWorthOut)
def net_worth(
    db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> NetWorthOut:
    """Total kekayaan bersih = jumlah saldo semua akun.

    Transfer & tabungan-goal adalah perpindahan antar akun (net nol), jadi jumlah
    ini mencerminkan uang riil yang dimiliki.
    """
    accounts = _list_out(db, user.id)
    return NetWorthOut(total=sum(a.balance for a in accounts), accounts=accounts)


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


@router.patch("/{account_id}", response_model=AccountOut)
def update_account(
    account_id: int,
    payload: AccountUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> AccountOut:
    account = db.get(Account, account_id)
    if account is None or account.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Akun tidak ditemukan")
    data = payload.model_dump(exclude_unset=True)
    if "name" in data and data["name"] is not None:
        account.name = data["name"]
    if "type" in data and data["type"] is not None:
        account.type = data["type"]
    if data.get("balance") is not None:
        # Make the computed balance equal the typed number (D-26): the transactions'
        # effect stays, so the opening balance absorbs the difference.
        effect = account_balance(db, user.id, account.id) - account.opening_balance
        account.opening_balance = data["balance"] - effect
    db.commit()
    db.refresh(account)
    return _out(account, account_balance(db, user.id, account.id))


@router.delete("/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(
    account_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> None:
    account = db.get(Account, account_id)
    if account is None or account.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Akun tidak ditemukan")
    db.delete(account)
    db.commit()
