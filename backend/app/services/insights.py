"""Unified insight sentences (M19, pages.md 5.6).

Shared by Beranda (top 3), Analitik (top 8), Mobile Insight (all), Tutup buku highlights
(top 3) and the Telegram bot's weekly insight. Priority: warnings -> unusual -> rising ->
upcoming bills -> good news. Factual tone, never judgemental.
"""

from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import now_local
from app.models import RecurringTx, SavingGoal
from app.services.analytics import patterns_report, summary_report
from app.services.budget import overview as budget_overview
from app.services.budget import resolve_period
from app.services.forecast import forecast
from app.services.goals import saved_amount
from app.services.ledger import account_balances
from app.services.money import rupiah
from app.services.period import current_period
from app.services.recurring import occurrences

_MON = ["", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"]


def _ratio(tenths: int) -> str:
    w, f = tenths // 10, tenths % 10
    return f"{w}×" if f == 0 else f"{w},{f}×"


def _add(items: list[dict], kind: str, text: str, highlight: str, target: str, icon: str) -> None:
    items.append({"kind": kind, "text": text, "highlight": highlight, "target": target, "icon": icon})


def build_insights(db: Session, user_id: int, month: str | None = None, limit: int | None = None) -> dict:
    period, day = resolve_period(db, user_id, month)
    is_current = period == current_period(day)
    p_qs = f"?periode={period}"

    items: list[dict] = []
    ov = budget_overview(db, user_id, period)
    summary = summary_report(db, user_id, month=period, compare="avg3")
    patterns = patterns_report(db, user_id, month=period)

    # 1. Warnings: forecast below zero (running period), budget over / warn.
    if is_current:
        fz: date | None = forecast(db, user_id, days=90)["first_below_zero"]
        if fz is not None:
            when = f"{fz.day} {_MON[fz.month]}"
            _add(items, "warning", f"Saldo diperkirakan di bawah nol pada {when}.", when, "/rencana/perkiraan", "alert")

    budgeted = [c for c in ov.categories if c.budget > 0]
    if ov.total_budget and ov.total_spent > ov.total_budget and (ov.total_budget_explicit or len(budgeted) != 1):
        _add(items, "warning", f"Total pengeluaran sudah melewati budget ({rupiah(ov.total_spent)} dari {rupiah(ov.total_budget)}).", rupiah(ov.total_spent), f"/rencana/budget{p_qs}", "alert")
    for c in [c for c in budgeted if c.status == "over"][:2]:
        _add(items, "warning", f"Pengeluaran {c.name} melewati budget ({rupiah(c.spent)} dari {rupiah(c.budget)}).", rupiah(c.spent), f"/riwayat{p_qs}&kategori={c.category_id}", "alert")
    for c in [c for c in budgeted if c.status == "warn"][:1]:
        _add(items, "warning", f"Budget {c.name} sudah terpakai {c.pct}% ({rupiah(c.spent)} dari {rupiah(c.budget)}).", f"{c.pct}%", f"/riwayat{p_qs}&kategori={c.category_id}", "alert")

    # 2. Unusual transactions & 3. Rising categories (5.5, D6).
    for u in patterns["unusual"][:2]:
        desc = f" ({u['description']})" if u.get("description") else ""
        _add(items, "unusual", f"Transaksi besar di {u['category_name']}{desc}: {rupiah(u['amount'])}, sekitar {_ratio(u['ratio_tenths'])} median biasanya.", rupiah(u["amount"]), f"/riwayat{p_qs}&kategori={u['category_id']}", "spark")
    for r in patterns["rising_categories"][:2]:
        _add(items, "rising", f"{r['name']} +{r['pct']}% di atas biasanya ({rupiah(r['spent'])} dibanding biasanya {rupiah(r['usual'])}).", f"+{r['pct']}%", f"/riwayat{p_qs}&kategori={r['category_id']}", "arrow-up")

    # 4. Upcoming bills in next 7 days (running period).
    if is_current:
        today = now_local().date()
        recs = list(db.scalars(select(RecurringTx).where(RecurringTx.user_id == user_id, RecurringTx.active.is_(True), RecurringTx.type == "expense")))
        hits = [(len(occurrences(r, today, today + timedelta(days=7))), int(r.amount)) for r in recs]
        bill_count = sum(n for n, _ in hits)
        if bill_count > 0:
            total_b = sum(n * a for n, a in hits)
            _add(items, "bill", f"Ada {bill_count} tagihan rutin dalam 7 hari ke depan, total {rupiah(total_b)}.", rupiah(total_b), "/rencana/tagihan", "refresh")

    # 5. Good news: savings rate up, spending below usual, goal reached.
    sr, base_sr = summary["savings_rate"], summary["baseline_savings_rate"]
    if sr is not None and base_sr is not None and sr >= base_sr + 5:
        _add(items, "good", f"Tingkat tabungan naik ke {sr}% (biasanya {base_sr}%).", f"{sr}%", f"/analitik/arus-kas{p_qs}", "check")
    exp_delta = summary["expense_delta_pct"]
    if exp_delta is not None and exp_delta <= -10 and summary["baseline_expense"] and summary["total_expense"] > 0:
        _add(items, "good", f"Pengeluaran {abs(exp_delta)}% lebih rendah dari biasanya ({rupiah(summary['total_expense'])} dibanding {rupiah(summary['baseline_expense'])}).", f"−{abs(exp_delta)}%", f"/analitik/ringkasan{p_qs}", "arrow-down")
    if is_current:
        goals = list(db.scalars(select(SavingGoal).where(SavingGoal.user_id == user_id).order_by(SavingGoal.priority, SavingGoal.created_at)))
        if goals:
            bals = account_balances(db, user_id)
            for g in goals:
                saved = saved_amount(g, bals)
                if saved >= g.target_amount:
                    _add(items, "good", f"Target {g.name} sudah tercapai ({rupiah(saved)}).", g.name, "/rencana/target", "trophy")
                    break

    return {"period": period, "periods_used": summary["baseline_periods"], "items": items[:limit] if limit is not None else items}
