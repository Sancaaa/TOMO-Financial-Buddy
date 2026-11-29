from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.clock import now_local
from app.core.database import get_db
from app.models import Account, SavingGoal, Transaction, User
from app.schemas.goal import GoalContribute, GoalCreate, GoalOut, GoalUpdate
from app.services.ledger import account_balances
from app.services.money import percent

router = APIRouter(
    prefix="/goals", tags=["goals"], dependencies=[Depends(get_current_user)]
)


def _get_owned_goal(db: Session, gid: int, user_id: int) -> SavingGoal:
    g = db.get(SavingGoal, gid)
    if g is None or g.user_id != user_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Target tidak ditemukan")
    return g


def _assert_owned_account(db: Session, account_id: int | None, user_id: int) -> None:
    if account_id is None:
        return
    acc = db.get(Account, account_id)
    if acc is None or acc.user_id != user_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Akun tidak ditemukan")


def _saved(g: SavingGoal, balances: dict[int, int]) -> int:
    """Progress: the linked account's balance (D-26), else the manual counter."""
    return balances.get(g.account_id, 0) if g.account_id is not None else g.saved_amount


def _to_out(g: SavingGoal, balances: dict[int, int]) -> GoalOut:
    target = g.target_amount
    saved = _saved(g, balances)
    return GoalOut(
        id=g.id,
        name=g.name,
        target_amount=target,
        saved_amount=saved,
        target_date=g.target_date,
        account_id=g.account_id,
        pct=max(percent(saved, target), 0),
        achieved=saved >= target,
    )


@router.get("", response_model=list[GoalOut])
def list_goals(
    db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> list[GoalOut]:
    goals = db.scalars(
        select(SavingGoal)
        .where(SavingGoal.user_id == user.id)
        .order_by(SavingGoal.created_at)
    ).all()
    balances = account_balances(db, user.id)
    return [_to_out(g, balances) for g in goals]


@router.post("", response_model=GoalOut, status_code=status.HTTP_201_CREATED)
def create_goal(
    payload: GoalCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> GoalOut:
    data = payload.model_dump()
    _assert_owned_account(db, data.get("account_id"), user.id)
    g = SavingGoal(user_id=user.id, **data)
    db.add(g)
    db.commit()
    db.refresh(g)
    return _to_out(g, account_balances(db, user.id))


@router.patch("/{gid}", response_model=GoalOut)
def update_goal(
    gid: int,
    payload: GoalUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> GoalOut:
    g = _get_owned_goal(db, gid, user.id)
    changes = payload.model_dump(exclude_unset=True)
    _assert_owned_account(db, changes.get("account_id"), user.id)
    for field, value in changes.items():
        setattr(g, field, value)
    db.commit()
    db.refresh(g)
    return _to_out(g, account_balances(db, user.id))


@router.post("/{gid}/contribute", response_model=GoalOut)
def contribute(
    gid: int,
    payload: GoalContribute,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> GoalOut:
    """Tambah/tarik tabungan.

    - Target dengan akun tabungan: progres = saldo akun itu. Kontribusi WAJIB
      menyebut `from_account_id`; yang dibuat hanya transfer sumber↔tabungan
      (positif: sumber → tabungan; negatif/tarik: tabungan → sumber). Counter
      `saved_amount` tidak disentuh.
    - Target tanpa akun: sekadar menaikkan/menurunkan counter.
    """
    g = _get_owned_goal(db, gid, user.id)
    linked = g.account_id is not None
    saved = _saved(g, account_balances(db, user.id))
    amount = payload.amount
    if amount < 0:  # tarik tak boleh melebihi yang sudah terkumpul
        amount = -min(-amount, max(saved, 0))

    if payload.from_account_id is not None and not linked:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Target ini belum punya akun tabungan. Set dulu di 'Edit target'.",
        )
    if linked and payload.amount != 0 and payload.from_account_id is None:
        # without a source account there is no money to move, and the goal has no counter
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Pilih akun sumber untuk memindahkan uang ke tabungan ini.",
        )

    if linked and amount != 0:
        if payload.from_account_id == g.account_id:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                "Akun sumber dan akun tabungan harus beda.",
            )
        _assert_owned_account(db, payload.from_account_id, user.id)
        _assert_owned_account(db, g.account_id, user.id)

        src, dst = (
            (payload.from_account_id, g.account_id)
            if amount > 0
            else (g.account_id, payload.from_account_id)
        )
        db.add(
            Transaction(
                user_id=user.id,
                amount=abs(amount),
                type="transfer",
                account_id=src,
                dest_account_id=dst,
                description=f"Nabung: {g.name}",
                occurred_at=now_local(),
                source="web",
            )
        )
    elif not linked:
        g.saved_amount = saved + amount
    db.commit()
    db.refresh(g)
    return _to_out(g, account_balances(db, user.id))


@router.delete("/{gid}", status_code=status.HTTP_204_NO_CONTENT)
def delete_goal(
    gid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> None:
    g = _get_owned_goal(db, gid, user.id)
    db.delete(g)
    db.commit()
