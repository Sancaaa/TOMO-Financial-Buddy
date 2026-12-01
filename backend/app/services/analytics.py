"""Analytics services for M19 (pages.md sections 3.7 and 5).

Whole rupiah only, floored division (`//`), `percent()` for percentages (D-25).
D6 thresholds (confirmed 2026-11-30):
- unusual: >= 3x category median over last 3 complete periods AND >= Rp100.000 (max 5)
- rising:  >= +30% AND >= +Rp100.000 above usual to the same day of the cycle
"""

from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.clock import LOCAL_TZ, now_local
from app.models import Account, Category, Receipt, RecurringTx, Transaction
from app.services.budget import overview as budget_overview
from app.services.budget import resolve_period
from app.services.ledger import account_balances
from app.services.money import month_label, percent
from app.services.period import add_periods, period_bounds, period_of, prev_period
from app.services.usual import (
    capped_bounds,
    complete_periods_before,
    same_day_cutoff,
    usual_expense_by_category,
    usual_totals,
)

UNUSUAL_MULTIPLIER = 3
UNUSUAL_MIN_AMOUNT = 100_000
UNUSUAL_MAX_ITEMS = 5
RISING_MIN_PCT = 30
RISING_MIN_DELTA = 100_000
DEFAULT_SMALL = 25_000

_MON = ["", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"]
_LEBARAN = {2024: 4, 2025: 3, 2026: 3, 2027: 3, 2028: 2, 2029: 2, 2030: 2}


def _local(dt: datetime) -> datetime:
    return (dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt).astimezone(LOCAL_TZ)


def _season_note(year: int, mon: int) -> str | None:
    if _LEBARAN.get(year) == mon:
        return "Lebaran"
    return "Tahun ajaran baru" if mon == 7 else ("Libur akhir tahun" if mon == 12 else None)


def _level(total: int, thresholds: list[int]) -> int:
    if total <= 0:
        return 0
    if len(thresholds) < 3 or thresholds[2] <= 0:
        return 1
    for idx, t in enumerate(thresholds, start=1):
        if total <= t:
            return idx
    return 4


def _median(vals: list[int]) -> int:
    s = sorted(vals)
    m = len(s) // 2
    return s[m] if len(s) % 2 else (s[m - 1] + s[m]) // 2


def _first_tx(db: Session, user_id: int) -> datetime | None:
    first = db.scalar(select(func.min(Transaction.occurred_at)).where(Transaction.user_id == user_id))
    return first.replace(tzinfo=timezone.utc) if first and first.tzinfo is None else first


def _cat_names(db: Session, user_id: int) -> dict[int, str]:
    return {c.id: c.name for c in db.scalars(select(Category).where(Category.user_id == user_id))}


def _period_chain(period: str, day: int, count: int) -> list[tuple[str, datetime, datetime]]:
    labels = [period]
    for _ in range(count - 1):
        labels.append(prev_period(labels[-1]))
    labels.reverse()
    return [(lbl, *period_bounds(lbl, day)) for lbl in labels]


def _tx_where(user_id: int, start: datetime, end: datetime, acc_ids: list[int], *extra):
    conds = [Transaction.user_id == user_id, Transaction.occurred_at >= start, Transaction.occurred_at <= end, *extra]
    if acc_ids:
        conds.append(Transaction.account_id.in_(acc_ids))
    return conds


def check_owned_accounts(db: Session, user_id: int, account_ids: list[int] | None) -> list[int]:
    if not account_ids:
        return []
    unique = list(dict.fromkeys(account_ids))
    owned = set(db.scalars(select(Account.id).where(Account.user_id == user_id, Account.id.in_(unique))))
    if len(owned) != len(unique):
        raise ValueError("Akun tidak ditemukan")
    return unique


def check_owned_category(db: Session, user_id: int, category_id: int | None) -> int | None:
    if category_id is None:
        return None
    cat = db.get(Category, category_id)
    if cat is None or cat.user_id != user_id:
        raise ValueError("Kategori tidak ditemukan")
    return category_id


def window_bounds(
    db: Session, user_id: int, month: str | None, date_from: date | None, date_to: date | None
) -> tuple[str | None, int, datetime, datetime]:
    has_range = date_from is not None or date_to is not None
    if month is not None and has_range:
        raise ValueError("Pilih periode atau rentang tanggal, jangan keduanya")
    period, day = resolve_period(db, user_id, month)
    if not has_range:
        return period, day, *period_bounds(period, day)
    d_to = date_to or now_local().date()
    d_from = date_from or (d_to - timedelta(days=29))
    if d_from > d_to:
        raise ValueError("Tanggal awal harus sebelum tanggal akhir")
    return (
        None,
        day,
        datetime(d_from.year, d_from.month, d_from.day, 0, 0, 0, tzinfo=LOCAL_TZ),
        datetime(d_to.year, d_to.month, d_to.day, 23, 59, 59, 999999, tzinfo=LOCAL_TZ),
    )


def _window_stats(db: Session, user_id: int, start: datetime, end: datetime, acc_ids: list[int]):
    rows = db.execute(
        select(Transaction.type, Transaction.amount, Transaction.category_id, Transaction.source)
        .where(*_tx_where(user_id, start, end, acc_ids))
    ).all()
    income = expense = fixed = count = 0
    by_cat: dict[int | None, int] = defaultdict(int)
    by_inc_cat: dict[int | None, int] = defaultdict(int)
    for ttype, amount, cid, source in rows:
        count += 1
        amt = int(amount)
        if ttype == "income":
            income += amt
            by_inc_cat[cid] += amt
        elif ttype == "expense":
            expense += amt
            by_cat[cid] += amt
            if source == "recurring":
                fixed += amt
    return income, expense, count, fixed, dict(by_cat), dict(by_inc_cat)


def _baseline(db: Session, user_id: int, period: str | None, day: int, start: datetime, end: datetime, acc_ids: list[int], compare: str):
    if period is None:
        if compare != "prev":
            return 0, 0, {}, 0, None
        first = _first_tx(db, user_id)
        n_days = (end.date() - start.date()).days + 1
        p_end = start - timedelta(microseconds=1)
        if first is None or p_end < first:
            return 0, 0, {}, 0, None
        b_inc, b_exp, _, _, b_cat, _ = _window_stats(db, user_id, start - timedelta(days=n_days), p_end, acc_ids)
        return b_exp, b_inc, b_cat, 1, None

    cutoff = same_day_cutoff(period, day)
    if compare in ("avg3", "avg6"):
        n = 3 if compare == "avg3" else 6
        b_exp, b_inc, used = usual_totals(db, user_id, period, day, n=n, cutoff_days=cutoff, account_ids=acc_ids or None)
        b_cat, _ = usual_expense_by_category(db, user_id, period, day, n=n, cutoff_days=cutoff, account_ids=acc_ids or None)
        return b_exp, b_inc, b_cat, used, cutoff

    first = _first_tx(db, user_id)
    target = prev_period(period) if compare == "prev" else add_periods(period, -12)
    if first is None or period_bounds(target, day)[1] < first:
        return 0, 0, {}, 0, cutoff
    b_inc, b_exp, _, _, b_cat, _ = _window_stats(db, user_id, *capped_bounds(target, day, cutoff), acc_ids)
    return b_exp, b_inc, b_cat, 1, cutoff


def _bucket_rows(rows, buckets: list[tuple[str, datetime, datetime]]):
    """Assign (type, amount, at) rows into chronological buckets; returns (inc, exp, active_keys)."""
    inc, exp, active = defaultdict(int), defaultdict(int), set()
    for ttype, amount, at in rows:
        amt = int(amount)
        for key, bs, be in buckets:
            if bs <= at <= be:
                active.add(key)
                (inc if ttype == "income" else exp)[key] += amt
                break
    return inc, exp, active


def summary_report(
    db: Session, user_id: int, month: str | None = None,
    date_from: date | None = None, date_to: date | None = None,
    account_ids: list[int] | None = None, compare: str = "avg3",
) -> dict:
    acc_ids = check_owned_accounts(db, user_id, account_ids)
    period, day, start, end = window_bounds(db, user_id, month, date_from, date_to)
    income, expense, count, fixed, by_cat, by_inc_cat = _window_stats(db, user_id, start, end, acc_ids)
    net = income - expense
    b_exp, b_inc, b_cat, b_periods, cutoff = _baseline(db, user_id, period, day, start, end, acc_ids, compare)
    has_base = b_periods > 0
    b_net = (b_inc - b_exp) if has_base else None
    names = _cat_names(db, user_id)

    slices = []
    for cid, total in sorted(by_cat.items(), key=lambda kv: (-kv[1], names.get(kv[0] or -1, ""))):
        base_val = b_cat.get(cid, 0) if has_base else None
        slices.append({
            "category_id": cid,
            "name": names.get(cid, "Tanpa kategori") if cid is not None else "Tanpa kategori",
            "total": total,
            "share_pct": percent(total, expense),
            "baseline": base_val,
            "delta_pct": percent(total - base_val, base_val) if (base_val and base_val > 0) else None,
        })

    inc_slices = [
        {
            "category_id": cid,
            "name": names.get(cid, "Tanpa kategori") if cid is not None else "Tanpa kategori",
            "total": total,
            "share_pct": percent(total, income),
            "baseline": None,
            "delta_pct": None,
        }
        for cid, total in sorted(by_inc_cat.items(), key=lambda kv: (-kv[1], names.get(kv[0] or -1, "")))
    ]

    return {
        "month": period or "", "start": start.date(), "end": end.date(),
        "total_expense": expense, "total_income": income, "net": net,
        "savings_rate": percent(net, income) if income > 0 else None, "count": count,
        "fixed_expense": fixed, "flexible_expense": expense - fixed,
        "fixed_pct": percent(fixed, expense), "flexible_pct": percent(expense - fixed, expense),
        "compare_mode": compare, "baseline_periods": b_periods, "same_day_cutoff": cutoff,
        "baseline_expense": b_exp if has_base else None,
        "baseline_income": b_inc if has_base else None,
        "baseline_net": b_net,
        "baseline_savings_rate": percent(b_net, b_inc) if (has_base and b_inc > 0 and b_net is not None) else None,
        "expense_delta_pct": percent(expense - b_exp, b_exp) if (has_base and b_exp > 0) else None,
        "income_delta_pct": percent(income - b_inc, b_inc) if (has_base and b_inc > 0) else None,
        "per_category": slices,
        "income_per_category": inc_slices,
    }


def trend_series(
    db: Session, user_id: int, by: str = "month", months: int = 6, month: str | None = None,
    date_from: date | None = None, date_to: date | None = None,
    account_ids: list[int] | None = None, category_id: int | None = None,
) -> list[dict]:
    acc_ids = check_owned_accounts(db, user_id, account_ids)
    cid = check_owned_category(db, user_id, category_id)
    period, day, start, end = window_bounds(db, user_id, month, date_from, date_to)

    buckets: list[tuple[str, str, datetime, datetime]] = []
    if by == "month":
        if period is not None:
            chain = _period_chain(period, day, months)
        else:
            cur, p_end, chain = period_of(start.date(), day), period_of(end.date(), day), []
            while cur <= p_end and len(chain) < 24:
                chain.append((cur, *period_bounds(cur, day)))
                cur = add_periods(cur, 1)
        buckets = [(lbl, _MON[int(lbl.split("-")[1])], bs, be) for lbl, bs, be in chain]
    elif by == "day":
        d_start = max(start.date(), end.date() - timedelta(days=89))
        for i in range((end.date() - d_start).days + 1):
            d = d_start + timedelta(days=i)
            buckets.append((
                d.isoformat(), f"{d.day} {_MON[d.month]}",
                datetime(d.year, d.month, d.day, 0, 0, 0, tzinfo=LOCAL_TZ),
                datetime(d.year, d.month, d.day, 23, 59, 59, 999999, tzinfo=LOCAL_TZ),
            ))
    elif by == "week":
        d_cur = start.date()
        while d_cur <= end.date():
            w_end = min(end.date(), d_cur + timedelta(days=6))
            buckets.append((
                d_cur.isoformat(), f"{d_cur.day} {_MON[d_cur.month]}",
                datetime(d_cur.year, d_cur.month, d_cur.day, 0, 0, 0, tzinfo=LOCAL_TZ),
                datetime(w_end.year, w_end.month, w_end.day, 23, 59, 59, 999999, tzinfo=LOCAL_TZ),
            ))
            d_cur = w_end + timedelta(days=1)
    else:  # year
        first = _first_tx(db, user_id)
        start_y = max(end.year - 4, _local(first).year if first else end.year - 1)
        start_y = min(start_y, end.year - 1)
        for y in range(start_y, end.year + 1):
            buckets.append((str(y), str(y), period_bounds(f"{y:04d}-01", day)[0], period_bounds(f"{y:04d}-12", day)[1]))

    if not buckets:
        return []
    extra = [Transaction.type.in_(("income", "expense"))]
    if cid is not None:
        extra.append(Transaction.category_id == cid)
    rows = db.execute(
        select(Transaction.type, Transaction.amount, Transaction.occurred_at)
        .where(*_tx_where(user_id, buckets[0][2], buckets[-1][3], acc_ids, *extra))
    ).all()
    inc, exp, _ = _bucket_rows(rows, [(k, bs, be) for k, _, bs, be in buckets])
    return [
        {"month": k, "label": lbl, "start": bs.date(), "end": be.date(), "expense": exp[k], "income": inc[k]}
        for k, lbl, bs, be in buckets
    ]


def heatmap_report(
    db: Session, user_id: int, month: str | None = None,
    date_from: date | None = None, date_to: date | None = None, account_ids: list[int] | None = None,
) -> dict:
    acc_ids = check_owned_accounts(db, user_id, account_ids)
    period, day, start, end = window_bounds(db, user_id, month, date_from, date_to)
    rows = db.execute(
        select(Transaction.occurred_at, Transaction.amount)
        .where(*_tx_where(user_id, start, end, acc_ids, Transaction.type == "expense"))
    ).all()
    by_date: dict[date, int] = defaultdict(int)
    for at, amt in rows:
        by_date[_local(at).date()] += int(amt)

    n_days = (end.date() - start.date()).days + 1
    raw = [(start.date() + timedelta(days=i), by_date[start.date() + timedelta(days=i)]) for i in range(n_days)]

    ref_daily, ref_source = 0, "none"
    if period is not None and not acc_ids:
        tb = budget_overview(db, user_id, period).total_budget
        if tb and tb > 0:
            ref_daily, ref_source = tb // n_days, "budget"
    if ref_daily == 0 and period is not None:
        u_exp, _, used = usual_totals(db, user_id, period, day, n=3, account_ids=acc_ids or None)
        if used > 0 and u_exp > 0:
            ref_daily, ref_source = u_exp // n_days, "usual"

    if ref_daily > 0:
        thresholds = [ref_daily // 2, ref_daily, (ref_daily * 3) // 2]
    else:
        mx = max((t for _, t in raw), default=0)
        thresholds = [mx // 4, mx // 2, (mx * 3) // 4] if mx > 0 else [0, 0, 0]

    return {
        "month": period or "", "start": start.date(), "end": end.date(),
        "first_weekday": start.weekday(), "reference_daily": ref_daily,
        "reference_source": ref_source, "thresholds": thresholds,
        "days": [{"date": d, "total": t, "level": _level(t, thresholds)} for d, t in raw],
    }


def top_merchants_report(
    db: Session, user_id: int, month: str | None = None,
    date_from: date | None = None, date_to: date | None = None,
    account_ids: list[int] | None = None, limit: int = 8,
) -> dict:
    acc_ids = check_owned_accounts(db, user_id, account_ids)
    period, _, start, end = window_bounds(db, user_id, month, date_from, date_to)
    rows = db.execute(
        select(Receipt.merchant, func.sum(Transaction.amount), func.count(Transaction.id))
        .join(Receipt, Receipt.id == Transaction.receipt_id)
        .where(*_tx_where(user_id, start, end, acc_ids, Transaction.type == "expense", Receipt.merchant.is_not(None)))
        .group_by(Receipt.merchant)
        .order_by(func.sum(Transaction.amount).desc())
        .limit(limit)
    ).all()
    return {
        "month": period or "", "start": start.date(), "end": end.date(),
        "merchants": [{"merchant": m, "total": int(t), "count": int(c)} for m, t, c in rows],
    }


def category_matrix(
    db: Session, user_id: int, periods: int = 12, month: str | None = None, account_ids: list[int] | None = None
) -> dict:
    acc_ids = check_owned_accounts(db, user_id, account_ids)
    period, day = resolve_period(db, user_id, month)
    chain = _period_chain(period, day, periods)

    rows = db.execute(
        select(Transaction.category_id, Transaction.amount, Transaction.occurred_at)
        .where(*_tx_where(user_id, chain[0][1], chain[-1][2], acc_ids, Transaction.type == "expense"))
    ).all()
    grid: dict[int | None, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    col_tot: dict[str, int] = defaultdict(int)
    active: set[str] = set()
    for cid, amt, at in rows:
        for lbl, bs, be in chain:
            if bs <= at <= be:
                grid[cid][lbl] += int(amt)
                col_tot[lbl] += int(amt)
                active.add(lbl)
                break

    mx = max((v for m in grid.values() for v in m.values() if v > 0), default=0)
    thresholds = [mx // 4, mx // 2, (mx * 3) // 4] if mx > 0 else [0, 0, 0]
    names = _cat_names(db, user_id)

    row_items = [
        {
            "category_id": cid,
            "name": names.get(cid, "Tanpa kategori") if cid is not None else "Tanpa kategori",
            "total": sum(by_p.values()),
            "cells": [{"month": lbl, "amount": by_p[lbl], "level": _level(by_p[lbl], thresholds)} for lbl, _, _ in chain],
        }
        for cid, by_p in grid.items()
        if sum(by_p.values()) > 0
    ]
    row_items.sort(key=lambda r: (-r["total"], r["name"]))
    return {
        "periods": [{"month": lbl, "label": _MON[int(lbl.split("-")[1])], "start": bs.date(), "end": be.date()} for lbl, bs, be in chain],
        "periods_with_data": len(active),
        "thresholds": thresholds,
        "rows": row_items,
        "totals": [{"month": lbl, "total": col_tot[lbl]} for lbl, _, _ in chain],
    }


def cashflow_report(
    db: Session, user_id: int, periods: int = 12, month: str | None = None, account_ids: list[int] | None = None
) -> dict:
    acc_ids = check_owned_accounts(db, user_id, account_ids)
    period, day = resolve_period(db, user_id, month)
    chain = _period_chain(period, day, periods)

    nw_ids = set(acc_ids) if acc_ids else set(
        db.scalars(select(Account.id).where(Account.user_id == user_id, Account.archived_at.is_(None)))
    )
    rows = db.execute(
        select(Transaction.type, Transaction.amount, Transaction.occurred_at)
        .where(*_tx_where(user_id, chain[0][1], chain[-1][2], acc_ids, Transaction.type.in_(("income", "expense"))))
    ).all()
    inc, exp, active = _bucket_rows(rows, chain)

    points = []
    for lbl, bs, be in chain:
        i_val, e_val = inc[lbl], exp[lbl]
        net = i_val - e_val
        bals = account_balances(db, user_id, before=be + timedelta(microseconds=1))
        points.append({
            "month": lbl, "label": _MON[int(lbl.split("-")[1])],
            "start": bs.date(), "end": be.date(),
            "income": i_val, "expense": e_val, "net": net,
            "savings_rate": percent(net, i_val) if i_val > 0 else None,
            "net_worth": sum(v for aid, v in bals.items() if aid in nw_ids),
        })
    return {"periods_with_data": len(active), "points": points}


def patterns_report(
    db: Session, user_id: int, month: str | None = None,
    date_from: date | None = None, date_to: date | None = None,
    account_ids: list[int] | None = None, small: int = DEFAULT_SMALL,
) -> dict:
    acc_ids = check_owned_accounts(db, user_id, account_ids)
    period, day, start, end = window_bounds(db, user_id, month, date_from, date_to)
    txs = list(db.scalars(select(Transaction).where(*_tx_where(user_id, start, end, acc_ids, Transaction.type == "expense"))))

    n_days = (end.date() - start.date()).days + 1
    weekday, cycle_day = [0] * 7, [0] * n_days
    total = small_count = small_sum = 0
    by_cat: dict[int | None, int] = defaultdict(int)
    for tx in txs:
        amt, loc = int(tx.amount), _local(tx.occurred_at)
        weekday[loc.weekday()] += amt
        off = (loc.date() - start.date()).days
        if 0 <= off < n_days:
            cycle_day[off] += amt
        by_cat[tx.category_id] += amt
        total += amt
        if amt <= small:
            small_count += 1
            small_sum += amt

    names = _cat_names(db, user_id)
    acc_names = {a.id: a.name for a in db.scalars(select(Account).where(Account.user_id == user_id))}
    ref_period = period or period_of(end.date(), day)
    used = complete_periods_before(db, user_id, ref_period, day, n=3)

    unusual: list[dict] = []
    if used:
        cat_vals: dict[int, list[int]] = defaultdict(list)
        for p in used:
            ps, pe = period_bounds(p, day)
            for cid, amt in db.execute(
                select(Transaction.category_id, Transaction.amount)
                .where(*_tx_where(user_id, ps, pe, acc_ids, Transaction.type == "expense", Transaction.category_id.is_not(None)))
            ).all():
                cat_vals[cid].append(int(amt))
        medians = {cid: _median(v) for cid, v in cat_vals.items() if v}
        for tx in txs:
            med = medians.get(tx.category_id or -1, 0)
            amt = int(tx.amount)
            if tx.category_id is not None and med > 0 and amt >= UNUSUAL_MIN_AMOUNT and amt >= UNUSUAL_MULTIPLIER * med:
                unusual.append({
                    "transaction_id": tx.id, "occurred_at": tx.occurred_at, "description": tx.description,
                    "category_id": tx.category_id, "category_name": names.get(tx.category_id, "Tanpa kategori"),
                    "account_name": acc_names.get(tx.account_id) if tx.account_id else None,
                    "amount": amt, "category_median": med, "ratio_tenths": (amt * 10) // med,
                })
        unusual = sorted(unusual, key=lambda u: (-u["amount"], u["occurred_at"]))[:UNUSUAL_MAX_ITEMS]

    rising: list[dict] = []
    if period is not None and used:
        usual_by, _ = usual_expense_by_category(
            db, user_id, period, day, n=3, cutoff_days=same_day_cutoff(period, day), account_ids=acc_ids or None
        )
        for cid, spent in by_cat.items():
            u = usual_by.get(cid, 0) if cid is not None else 0
            if cid is not None and u > 0:
                delta, pct = spent - u, percent(spent - u, u)
                if delta >= RISING_MIN_DELTA and pct >= RISING_MIN_PCT:
                    rising.append({"category_id": cid, "name": names.get(cid, "Tanpa kategori"), "spent": spent, "usual": u, "delta": delta, "pct": pct})
        rising.sort(key=lambda r: (-r["delta"], r["name"]))

    recs = list(db.scalars(select(RecurringTx).where(RecurringTx.user_id == user_id, RecurringTx.type == "expense", RecurringTx.active.is_(True))))
    return {
        "month": period or "", "start": start.date(), "end": end.date(),
        "weekday": weekday, "cycle_day": cycle_day,
        "small": {"threshold": small, "count": small_count, "expense": small_sum, "share_pct": percent(small_sum, total), "total_count": len(txs)},
        "unusual": unusual, "unusual_periods_used": len(used), "rising_categories": rising,
        "new_subscriptions": [
            {"id": r.id, "description": r.description, "amount": int(r.amount), "frequency": r.frequency}
            for r in recs if start <= _local(r.created_at) <= end
        ],
        "active_subscriptions_count": len(recs),
    }


def year_report(db: Session, user_id: int, year: int | None = None, account_ids: list[int] | None = None) -> dict:
    acc_ids = check_owned_accounts(db, user_id, account_ids)
    cur_period, day = resolve_period(db, user_id, None)
    y = year or int(cur_period.split("-")[0])
    chain = [(f"{y:04d}-{m:02d}", *period_bounds(f"{y:04d}-{m:02d}", day)) for m in range(1, 13)]

    rows = db.execute(
        select(Transaction.type, Transaction.category_id, Transaction.amount, Transaction.occurred_at)
        .where(*_tx_where(user_id, chain[0][1], chain[-1][2], acc_ids, Transaction.type.in_(("income", "expense"))))
    ).all()
    inc, exp, active = _bucket_rows([(t, a, at) for t, _, a, at in rows], chain)
    cat_by: dict[int | None, int] = defaultdict(int)
    for t, cid, a, _ in rows:
        if t == "expense":
            cat_by[cid] += int(a)

    months = [
        {
            "month": lbl, "label": _MON[idx], "start": bs.date(), "end": be.date(),
            "income": inc[lbl], "expense": exp[lbl], "net": inc[lbl] - exp[lbl],
            "season_note": _season_note(y, idx),
        }
        for idx, (lbl, bs, be) in enumerate(chain, start=1)
    ]
    tot_in, tot_out = sum(m["income"] for m in months), sum(m["expense"] for m in months)
    top_m = max((m for m in months if m["expense"] > 0), key=lambda m: m["expense"], default=None)
    names = _cat_names(db, user_id)

    return {
        "year": y, "start": chain[0][1].date(), "end": chain[-1][2].date(),
        "periods_with_data": len(active), "total_income": tot_in, "total_expense": tot_out,
        "net": tot_in - tot_out, "savings_rate": percent(tot_in - tot_out, tot_in) if tot_in > 0 else None,
        "busiest_period": {"month": top_m["month"], "label": month_label(top_m["month"]), "expense": top_m["expense"]} if top_m else None,
        "months": months,
        "per_category": [
            {
                "category_id": cid,
                "name": names.get(cid, "Tanpa kategori") if cid is not None else "Tanpa kategori",
                "total": tot, "share_pct": percent(tot, tot_out),
            }
            for cid, tot in sorted(cat_by.items(), key=lambda kv: (-kv[1], names.get(kv[0] or -1, "")))
        ],
    }
