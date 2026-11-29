"""Account balances, computed from transactions (D-26). Nothing is stored or adjusted.

balance = opening_balance + income - expense - transfers out + transfers in

A deleted account's transactions have `account_id` set to NULL by the database, so
they no longer count toward any balance.
"""

from datetime import datetime

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.models import Account, Transaction


def account_balances(
    db: Session, user_id: int, account_id: int | None = None, before: datetime | None = None
) -> dict[int, int]:
    """Balance of every account of `user_id` (or just `account_id`), in one query.

    With `before`, only rows that happened strictly before that moment count: the balance
    at the start of a period, which the saldo-per-day line of the Akun pages starts from.

    Two correlated sums per account: money on the account's own side (income plus,
    minus expense and transfers out), and transfers that arrive at it.
    """
    own_side_where = [Transaction.user_id == Account.user_id, Transaction.account_id == Account.id]
    in_where = [
        Transaction.user_id == Account.user_id,
        Transaction.type == "transfer",
        Transaction.dest_account_id == Account.id,
    ]
    if before is not None:
        own_side_where.append(Transaction.occurred_at < before)
        in_where.append(Transaction.occurred_at < before)
    own_side = (
        select(
            func.coalesce(
                func.sum(
                    case(
                        (Transaction.type == "income", Transaction.amount),
                        else_=-Transaction.amount,  # expense and transfer out
                    )
                ),
                0,
            )
        )
        .where(*own_side_where)
        .scalar_subquery()
    )
    transfers_in = (
        select(func.coalesce(func.sum(Transaction.amount), 0))
        .where(*in_where)
        .scalar_subquery()
    )
    stmt = select(Account.id, Account.opening_balance + own_side + transfers_in).where(
        Account.user_id == user_id
    )
    if account_id is not None:
        stmt = stmt.where(Account.id == account_id)
    return {acc_id: int(balance) for acc_id, balance in db.execute(stmt).all()}


def account_balance(db: Session, user_id: int, account_id: int) -> int:
    """Balance of one account of `user_id`; 0 if it does not exist."""
    return account_balances(db, user_id, account_id).get(account_id, 0)
