from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.clock import now_local
from app.core.database import get_db
from app.models import Account, GoalDeposit, SavingGoal, Transaction, User
from app.schemas.goal import (
    GoalContribute,
    GoalCreate,
    GoalDepositOut,
    GoalOut,
    GoalUpdate,
)
from app.services.budget import cycle_start_day
from app.services.goals import goal_numbers, record_deposit, saved_amount
from app.services.ledger import account_balances
from app.services.money import percent
from app.services.notifications import notify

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


def _outs(db: Session, user_id: int, goals: list[SavingGoal]) -> list[GoalOut]:
    balances = account_balances(db, user_id)
    numbers = goal_numbers(db, user_id, goals, balances, cycle_start_day(db, user_id))
    result = []
    for g in goals:
        target = g.target_amount
        saved = saved_amount(g, balances)
        result.append(
            GoalOut(
                id=g.id,
                name=g.name,
                target_amount=target,
                saved_amount=saved,
                target_date=g.target_date,
                account_id=g.account_id,
                pct=max(percent(saved, target), 0),
                achieved=saved >= target,
                kind=g.kind,
                priority=g.priority,
                icon=g.icon,
                reserve_in_safe=g.reserve_in_safe,
                **numbers[g.id],
            )
        )
    return result


def _to_out(db: Session, g: SavingGoal) -> GoalOut:
    return _outs(db, g.user_id, [g])[0]


@router.get("", response_model=list[GoalOut])
def list_goals(
    db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> list[GoalOut]:
    goals = db.scalars(
        select(SavingGoal)
        .where(SavingGoal.user_id == user.id)
        .order_by(SavingGoal.created_at)
    ).all()
    return _outs(db, user.id, list(goals))


@router.post("", response_model=GoalOut, status_code=status.HTTP_201_CREATED)
def create_goal(
    payload: GoalCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> GoalOut:
    data = payload.model_dump()
    _assert_owned_account(db, data.get("account_id"), user.id)
    if data["reserve_in_safe"] is None:
        data["reserve_in_safe"] = data["kind"] == "sisihan"
    g = SavingGoal(user_id=user.id, **data)
    db.add(g)
    db.commit()
    db.refresh(g)
    return _to_out(db, g)


@router.patch("/{gid}", response_model=GoalOut)
def update_goal(
    gid: int,
    payload: GoalUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> GoalOut:
    g = _get_owned_goal(db, gid, user.id)
    changes = payload.model_dump(exclude_unset=True)
    for key in ("name", "target_amount", "kind", "priority", "reserve_in_safe"):
        if key in changes and changes[key] is None:  # NOT NULL columns
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT, "Isian tidak boleh dikosongkan"
            )
    _assert_owned_account(db, changes.get("account_id"), user.id)
    for field, value in changes.items():
        setattr(g, field, value)
    db.commit()
    db.refresh(g)
    return _to_out(db, g)


@router.get("/{gid}/deposits", response_model=list[GoalDepositOut])
def list_deposits(
    gid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> list[GoalDeposit]:
    """Deposit and withdrawal history, newest first."""
    _get_owned_goal(db, gid, user.id)
    return list(
        db.scalars(
            select(GoalDeposit)
            .where(GoalDeposit.user_id == user.id, GoalDeposit.goal_id == gid)
            .order_by(GoalDeposit.occurred_at.desc(), GoalDeposit.id.desc())
        ).all()
    )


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
    saved = saved_amount(g, account_balances(db, user.id))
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
        moved = Transaction(
            user_id=user.id,
            amount=abs(amount),
            type="transfer",
            account_id=src,
            dest_account_id=dst,
            description=f"Nabung: {g.name}",
            occurred_at=now_local(),
            source="web",
        )
        db.add(moved)
        db.flush()  # the history row points at its id
        record_deposit(db, user.id, g.id, amount, moved.id, moved.occurred_at)
    elif not linked:
        g.saved_amount = saved + amount
        if amount != 0:
            record_deposit(db, user.id, g.id, amount, None, now_local())
    if saved < g.target_amount <= saved + amount:
        notify(db, user.id, "goal", f"Target {g.name} sudah tercapai!", "/rencana/target")
    db.commit()
    db.refresh(g)
    return _to_out(db, g)


@router.delete("/{gid}", status_code=status.HTTP_204_NO_CONTENT)
def delete_goal(
    gid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> None:
    g = _get_owned_goal(db, gid, user.id)
    db.delete(g)
    db.commit()
