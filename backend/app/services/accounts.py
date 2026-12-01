"""Account rules for M17: balance adjustment, the per-account overview and the pattern.

Errors are plain exceptions, as in services/transactions.py: `ValueError` means "the
request is wrong" (the API answers 422).

Definitions are pages.md section 4: transfers between the user's own accounts are in
neither income nor expense, and an adjustment is a one-sided transfer, so it is out too.
Every division rounds down (D-25); percentages go through `percent()`.
"""

from collections import defaultdict
from datetime import date, datetime, timedelta

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.clock import LOCAL_TZ, now_local
from app.models import Account, Category, Transaction, User
from app.services.budget import resolve_period
from app.services.ledger import account_balance, account_balances
from app.services.money import MAX_AMOUNT, month_label, percent
from app.services.period import cycle_length, period_bounds, prev_period
from app.services.usual import same_day_cutoff, usual_expense_by_account

TREND_PERIODS = 6
DEFAULT_SMALL = 25_000


# --- balance adjustment (FR-6.7) ----------------------------------------------

def adjust_balance(
    db: Session,
    user: User,
    account: Account,
    target: int,
    note: str | None = None,
    occurred_at: datetime | None = None,
) -> Transaction:
    """Make `account`'s balance equal `target` by adding a visible adjustment row.

    The row is a transfer with only one side set (money appears from, or leaves to, outside
    the user's accounts). `ledger.account_balances` already moves a balance for such a row,
    and every income / expense sum skips transfers, so an adjustment changes the saldo but
    never the period's spending. The caller has checked the account is the user's.
    """
    diff = target - account_balance(db, user.id, account.id)
    if diff == 0:
        raise ValueError("Saldo sudah sama, tidak ada yang disesuaikan")
    if abs(diff) > MAX_AMOUNT:  # a transaction amount is capped (D-25)
        raise ValueError("Selisih saldo terlalu besar")
    up = diff > 0
    tx = Transaction(
        user_id=user.id,
        amount=abs(diff),
        type="transfer",
        account_id=None if up else account.id,
        dest_account_id=account.id if up else None,
        description="Penyesuaian saldo",
        note=note,
        occurred_at=occurred_at or now_local(),
        source="adjustment",
    )
    db.add(tx)
    db.commit()
    db.refresh(tx)
    return tx


def has_rows(db: Session, user_id: int, account_id: int) -> bool:
    """True when any transaction uses the account, on either side."""
    return (
        db.scalar(
            select(Transaction.id)
            .where(
                Transaction.user_id == user_id,
                or_(
                    Transaction.account_id == account_id,
                    Transaction.dest_account_id == account_id,
                ),
            )
            .limit(1)
        )
        is not None
    )


def _used_account_ids(db: Session, user_id: int) -> set[int]:
    """Every account id referenced by any transaction of `user_id`, on either side."""
    rows = db.execute(
        select(Transaction.account_id, Transaction.dest_account_id)
        .where(Transaction.user_id == user_id)
        .distinct()
    ).all()
    used: set[int] = set()
    for src, dst in rows:
        if src is not None:
            used.add(src)
        if dst is not None:
            used.add(dst)
    return used


# --- shared helpers -------------------------------------------------------------

def _local(dt: datetime) -> datetime:
    return dt.astimezone(LOCAL_TZ)  # UtcDateTime always returns an aware datetime


def _days_elapsed(start: datetime, end: datetime, today: date) -> int:
    """Days of the period so far, today included; the whole cycle once it is over; at least 1."""
    if today > end.date():
        return (end.date() - start.date()).days + 1
    return max(1, (today - start.date()).days + 1)


def _period_rows(db: Session, user_id: int, start: datetime, end: datetime):
    return db.execute(
        select(
            Transaction.type,
            Transaction.account_id,
            Transaction.dest_account_id,
            Transaction.category_id,
            Transaction.amount,
            Transaction.occurred_at,
        ).where(
            Transaction.user_id == user_id,
            Transaction.occurred_at >= start,
            Transaction.occurred_at <= end,
        )
    ).all()


def _saldo_lines(
    db: Session, user_id: int, start: datetime, end: datetime, rows, account_ids: list[int]
) -> dict[int, list[int]]:
    """End-of-day balance for every local day of the period up to today, per account.

    One balance query gives the saldo at the period start (everything before it); the
    period's own rows, which are few in a family, are walked in Python by local day.
    Transfers and adjustments are included here: they do move the saldo.
    """
    last_day = min(now_local().date(), end.date())
    n_days = (last_day - start.date()).days + 1
    if n_days <= 0:  # a period that has not started has no line yet
        return {a: [] for a in account_ids}
    wanted = set(account_ids)
    delta: dict[int, dict[int, int]] = {a: defaultdict(int) for a in account_ids}
    for ttype, acc, dest, _cat, amount, at in rows:
        day = (_local(at).date() - start.date()).days
        if day >= n_days:  # later than today: not in the line yet
            continue
        amount = int(amount)
        if ttype == "income":
            if acc in wanted:
                delta[acc][day] += amount
        else:  # expense and transfer leave the account; a transfer also arrives at dest
            if acc in wanted:
                delta[acc][day] -= amount
            if ttype == "transfer" and dest in wanted:
                delta[dest][day] += amount
    opening = account_balances(db, user_id, before=start)
    lines: dict[int, list[int]] = {}
    for a in account_ids:
        running, line = opening.get(a, 0), []
        for day in range(n_days):
            running += delta[a][day]
            line.append(running)
        lines[a] = line
    return lines


def _trend(db: Session, user_id: int, period: str, day: int) -> tuple[list[str], dict, dict, int]:
    """Six periods ending at `period`: ([labels oldest first], exp_by_acc, inc_by_acc, n).

    One query over the whole six-period window, bucketed in Python with the same
    `period_bounds` as `monthly_trend`; six queries would say the same thing more slowly.
    `n` is how many of the periods have any income or expense row.
    """
    labels = [period]
    for _ in range(TREND_PERIODS - 1):
        labels.append(prev_period(labels[-1]))
    labels.reverse()
    bounds = [period_bounds(label, day) for label in labels]
    rows = db.execute(
        select(
            Transaction.type, Transaction.account_id, Transaction.amount, Transaction.occurred_at
        ).where(
            Transaction.user_id == user_id,
            Transaction.type.in_(("income", "expense")),
            Transaction.occurred_at >= bounds[0][0],
            Transaction.occurred_at <= bounds[-1][1],
        )
    ).all()
    exp_by_acc: dict[int | None, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    inc_by_acc: dict[int | None, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    with_data: set[str] = set()
    for ttype, acc, amount, at in rows:
        for label, (b_start, b_end) in zip(labels, bounds):
            if b_start <= at <= b_end:
                with_data.add(label)
                if ttype == "expense":
                    exp_by_acc[acc][label] += int(amount)
                else:
                    inc_by_acc[acc][label] += int(amount)
                break
    return labels, exp_by_acc, inc_by_acc, len(with_data)


def _trend_entries(labels: list[str], exp_by_label, inc_by_label) -> list[dict]:
    return [
        {
            "month": label,
            "label": month_label(label),
            "expense": exp_by_label.get(label, 0),
            "income": inc_by_label.get(label, 0),
        }
        for label in labels
    ]


# --- GET /accounts/overview -------------------------------------------------------

def account_overview(db: Session, user: User, month: str | None) -> dict:
    period, day = resolve_period(db, user.id, month)
    start, end = period_bounds(period, day)
    elapsed = _days_elapsed(start, end, now_local().date())

    accounts = list(db.scalars(select(Account).where(Account.user_id == user.id)))
    cutoff_at = end + timedelta(microseconds=1) if end.date() < now_local().date() else None
    balances = account_balances(db, user.id, before=cutoff_at)
    rows = _period_rows(db, user.id, start, end)

    income: dict[int, int] = defaultdict(int)
    expense: dict[int, int] = defaultdict(int)
    touched: set[int] = set()
    total_in = total_out = un_in = un_out = 0
    known = {a.id for a in accounts}
    for ttype, acc, dest, _cat, amount, _at in rows:
        amount = int(amount)
        touched.update(x for x in (acc, dest) if x is not None)
        if ttype not in ("income", "expense"):
            continue  # transfers and adjustments: neither (pages.md 4)
        if ttype == "income":
            total_in += amount
        else:
            total_out += amount
        if acc in known:
            (income if ttype == "income" else expense)[acc] += amount
        elif ttype == "income":  # no account: kept apart so the sums still add up
            un_in += amount
        else:
            un_out += amount

    shown = [a for a in accounts if a.archived_at is None or a.id in touched]
    shown.sort(key=lambda a: (-expense[a.id], a.name))

    labels, exp_by_acc, inc_by_acc, periods_with_data = _trend(db, user.id, period, day)
    lines = _saldo_lines(db, user.id, start, end, rows, [a.id for a in shown])
    cutoff = same_day_cutoff(period, day)
    usual_by_acc, usual_periods = usual_expense_by_account(
        db, user.id, period, day, n=3, cutoff_days=cutoff
    )
    used_ids = _used_account_ids(db, user.id)
    positive_balance_total = sum(max(0, balances.get(a.id, 0)) for a in shown)

    cards = []
    for a in shown:
        inc, exp = income[a.id], expense[a.id]
        balance = balances.get(a.id, 0)
        # only an account that spends more than it receives runs out, so the others
        # have no "habis dalam"
        net_burn = (exp - inc) // elapsed if exp > inc else 0
        usual_exp = usual_by_acc.get(a.id, 0) if usual_periods > 0 else None
        usual_delta = (
            percent(exp - usual_exp, usual_exp)
            if (usual_exp is not None and usual_exp > 0)
            else None
        )
        cards.append(
            {
                "id": a.id,
                "name": a.name,
                "type": a.type,
                "archived": a.archived_at is not None,
                "can_delete": a.id not in used_ids,
                "balance": balance,
                "income": inc,
                "expense": exp,
                "net": inc - exp,
                "share_pct": percent(exp, total_out),
                "income_share_pct": percent(inc, total_in),
                "balance_share_pct": percent(balance, positive_balance_total) if balance > 0 else 0,
                "burn_per_day": exp // elapsed,
                "net_burn_per_day": net_burn,
                "days_left": balance // net_burn if net_burn > 0 and balance > 0 else None,
                "usual_expense": usual_exp,
                "usual_delta_pct": usual_delta,
                "trend": _trend_entries(labels, exp_by_acc[a.id], inc_by_acc[a.id]),
                "saldo": lines[a.id],
            }
        )
    return {
        "month": period,
        "label": month_label(period),
        "start": start.date(),
        "end": end.date(),
        "days_elapsed": elapsed,
        "total_balance": sum(balances.values()),
        "positive_balance_total": positive_balance_total,
        "total_in": total_in,
        "total_out": total_out,
        "net": total_in - total_out,
        "periods_with_data": periods_with_data,
        "usual_periods": usual_periods,
        "accounts": cards,
        "unassigned": {"income": un_in, "expense": un_out} if (un_in or un_out) else None,
    }


# --- GET /accounts/{id}/pattern ---------------------------------------------------

def account_pattern(
    db: Session, user: User, account: Account, month: str | None, small: int
) -> dict:
    period, day = resolve_period(db, user.id, month)
    start, end = period_bounds(period, day)
    rows = _period_rows(db, user.id, start, end)

    n_days = cycle_length(period, day)
    weekday = [0] * 7  # Senin..Minggu; no per-hour data, the hour is not reliable (pages.md 4)
    cycle_day = [0] * n_days
    n_weeks = (n_days + 6) // 7
    week_in = [0] * n_weeks
    week_out = [0] * n_weeks
    by_category: dict[int | None, int] = defaultdict(int)
    total = count = small_count = small_sum = 0
    for ttype, acc, _dest, cat, amount, at in rows:
        if acc != account.id or ttype not in ("income", "expense"):
            continue
        amount = int(amount)
        local = _local(at)
        offset = (local.date() - start.date()).days
        if ttype == "income":
            week_in[offset // 7] += amount
            continue
        weekday[local.weekday()] += amount
        cycle_day[offset] += amount
        week_out[offset // 7] += amount
        by_category[cat] += amount
        total += amount
        count += 1
        if amount <= small:  # "up to" the threshold: Rp25.000 itself is a small one
            small_count += 1
            small_sum += amount

    names = {
        c.id: c.name for c in db.scalars(select(Category).where(Category.user_id == user.id))
    }

    def name_of(cid: int | None) -> str:
        return names.get(cid, "Tanpa kategori") if cid is not None else "Tanpa kategori"

    ranked = sorted(by_category.items(), key=lambda kv: (-kv[1], name_of(kv[0])))
    top = [
        {
            "category_id": cid,
            "name": name_of(cid),
            "expense": exp,
            "share_pct": percent(exp, total),
        }
        for cid, exp in ranked[:5]
    ]
    rest = ranked[5:]

    labels, exp_by_acc, inc_by_acc, _n = _trend(db, user.id, period, day)
    line = _saldo_lines(db, user.id, start, end, rows, [account.id])[account.id]
    live_balance = account_balance(db, user.id, account.id)
    period_balance = (
        account_balances(
            db, user.id, account_id=account.id, before=end + timedelta(microseconds=1)
        ).get(account.id, 0)
        if end.date() < now_local().date()
        else live_balance
    )
    return {
        "account": {
            "id": account.id,
            "name": account.name,
            "type": account.type,
            "balance": live_balance,
            "archived": account.archived_at is not None,
        },
        "can_delete": not has_rows(db, user.id, account.id),
        "period_balance": period_balance,
        "income": sum(week_in),
        "expense": total,
        "month": period,
        "label": month_label(period),
        "start": start.date(),
        "end": end.date(),
        "weekday": weekday,
        "cycle_day": cycle_day,
        "top_categories": top,
        "other_categories": {"count": len(rest), "expense": sum(e for _c, e in rest)},
        "small": {
            "threshold": small,
            "count": small_count,
            "expense": small_sum,
            "share_pct": percent(small_sum, total),
            "total_count": count,
        },
        "weeks": [
            {
                "start": start.date() + timedelta(days=7 * i),
                "income": week_in[i],
                "expense": week_out[i],
            }
            for i in range(n_weeks)
        ],
        "trend": _trend_entries(labels, exp_by_acc[account.id], inc_by_acc[account.id]),
        "saldo": line,
    }
