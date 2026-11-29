from calendar import monthrange
from datetime import date

import pytest
from sqlalchemy import select

from app.core.clock import now_local
from app.models import Category, RecurringTx, Transaction
from app.services.alerts import check_budget_alerts


def _makan_id(auth_client) -> int:
    return next(c for c in auth_client.get("/categories").json() if c["name"] == "Makan")["id"]


def test_budget_overview_and_safe_to_spend(auth_client):
    makan = _makan_id(auth_client)
    assert auth_client.put("/budgets", json={"category_id": makan, "amount": 900000}).status_code == 204
    assert auth_client.put("/budgets", json={"category_id": None, "amount": 2000000}).status_code == 204
    auth_client.post("/transactions", json={"amount": 300000, "type": "expense", "category_id": makan})

    ov = auth_client.get("/budgets").json()
    assert float(ov["total_budget"]) == 2000000
    assert ov["total_budget_explicit"] is True
    assert float(ov["total_spent"]) == 300000
    cat = next(c for c in ov["categories"] if c["category_id"] == makan)
    assert float(cat["budget"]) == 900000
    assert float(cat["spent"]) == 300000
    assert cat["pct"] == 33
    assert cat["status"] == "ok"

    sts = auth_client.get("/budgets/safe-to-spend").json()
    assert sts["safe_to_spend"] is not None
    assert float(sts["total_budget"]) == 2000000


def test_budget_status_transitions(auth_client):
    makan = _makan_id(auth_client)
    auth_client.put("/budgets", json={"category_id": makan, "amount": 100000})
    auth_client.post("/transactions", json={"amount": 80000, "type": "expense", "category_id": makan})
    cat = next(c for c in auth_client.get("/budgets").json()["categories"] if c["category_id"] == makan)
    assert cat["status"] == "warn" and cat["pct"] == 80

    auth_client.post("/transactions", json={"amount": 40000, "type": "expense", "category_id": makan})
    cat = next(c for c in auth_client.get("/budgets").json()["categories"] if c["category_id"] == makan)
    assert cat["status"] == "over" and cat["pct"] == 120


def test_budget_default_derived_from_categories(auth_client):
    # tanpa budget total eksplisit, total diturunkan dari jumlah budget kategori
    makan = _makan_id(auth_client)
    auth_client.put("/budgets", json={"category_id": makan, "amount": 500000})
    ov = auth_client.get("/budgets").json()
    assert float(ov["total_budget"]) == 500000
    assert ov["total_budget_explicit"] is False


def _cat_id(auth_client, name):
    return next(c for c in auth_client.get("/categories").json() if c["name"] == name)["id"]


def test_derived_total_counts_only_budgeted_spending(auth_client):
    # total diturunkan dari budget Makan; belanja di kategori tak-berbudget (Hiburan)
    # TIDAK boleh menggerus envelope total.
    makan, hiburan = _cat_id(auth_client, "Makan"), _cat_id(auth_client, "Hiburan")
    auth_client.put("/budgets", json={"category_id": makan, "amount": 500000})
    auth_client.post("/transactions", json={"amount": 200000, "type": "expense", "category_id": makan})
    auth_client.post("/transactions", json={"amount": 300000, "type": "expense", "category_id": hiburan})

    ov = auth_client.get("/budgets").json()
    assert ov["total_budget_explicit"] is False
    assert float(ov["total_budget"]) == 500000
    assert float(ov["total_spent"]) == 200000   # hanya Makan, bukan Hiburan
    assert float(ov["total_remaining"]) == 300000


def test_explicit_total_counts_all_spending(auth_client):
    # total eksplisit = payung → semua belanja dihitung (termasuk tak-berbudget)
    makan, hiburan = _cat_id(auth_client, "Makan"), _cat_id(auth_client, "Hiburan")
    auth_client.put("/budgets", json={"category_id": None, "amount": 1000000})
    auth_client.post("/transactions", json={"amount": 200000, "type": "expense", "category_id": makan})
    auth_client.post("/transactions", json={"amount": 300000, "type": "expense", "category_id": hiburan})

    ov = auth_client.get("/budgets").json()
    assert ov["total_budget_explicit"] is True
    assert float(ov["total_spent"]) == 500000
    assert float(ov["total_remaining"]) == 500000


def _spend_today(db, category_name, amount, uid):
    cat = db.scalar(
        select(Category).where(Category.user_id == uid, Category.name == category_name)
    )
    db.add(Transaction(
        user_id=uid, amount=amount, type="expense",
        category_id=cat.id, occurred_at=now_local(),
    ))
    db.commit()
    return cat


def test_budget_alerts_dedup(db, uid):
    cat = db.scalar(
        select(Category).where(Category.user_id == uid, Category.name == "Makan")
    )
    cat.monthly_budget = 100000
    db.commit()

    _spend_today(db, "Makan", 85000, uid)
    msgs = check_budget_alerts(db, uid)
    assert any("80" in m or "sudah" in m for m in msgs)
    # rerun → tidak dobel
    assert check_budget_alerts(db, uid) == []

    _spend_today(db, "Makan", 20000, uid)  # total 105k → jebol
    msgs2 = check_budget_alerts(db, uid)
    assert any("jebol" in m for m in msgs2)


def test_budget_rollover(auth_client, db):
    makan = _makan_id(auth_client)
    # enable rollover for Makan
    cat = db.get(Category, makan)
    cat.budget_rollover = True
    cat.monthly_budget = 500000
    db.commit()

    # We need to simulate spending in the previous month.
    # We will do this by directly adding a transaction in the past.
    from app.core.clock import now_local
    from datetime import timedelta
    now = now_local()
    prev_month = now.replace(day=1) - timedelta(days=1)
    
    db.add(Transaction(
        user_id=cat.user_id, amount=400000, type="expense",
        category_id=makan, occurred_at=prev_month,
    ))
    db.commit()

    # The rollover should add 100k (500k - 400k) to the current month's budget
    ov = auth_client.get("/budgets").json()
    cat_ov = next(c for c in ov["categories"] if c["category_id"] == makan)
    
    assert float(cat_ov["budget"]) == 600000


def test_budget_period_override(auth_client, db):
    makan = _makan_id(auth_client)
    # default budget 500k
    auth_client.put("/budgets", json={"category_id": makan, "amount": 500000})

    # override for current period 700k
    from app.services.budget import current_period
    period = current_period()
    auth_client.put("/budgets", json={"category_id": makan, "amount": 700000, "period": period})

    ov = auth_client.get("/budgets").json()
    cat_ov = next(c for c in ov["categories"] if c["category_id"] == makan)

    assert float(cat_ov["budget"]) == 700000


def _future_day_this_month() -> date:
    """Tanggal di bulan berjalan yang >= hari ini (untuk next_run recurring)."""
    now = now_local()
    last = monthrange(now.year, now.month)[1]
    return date(now.year, now.month, min(now.day + 2, last))


def test_safe_to_spend_reserves_pending_recurring(auth_client, db, uid):
    # T1.1: tagihan rutin yang belum jatuh tempo disisihkan dari "sisa aman".
    auth_client.put("/budgets", json={"category_id": None, "amount": 2000000})
    auth_client.post("/transactions", json={"amount": 200000, "type": "expense"})

    db.add(RecurringTx(
        user_id=uid, amount=800000, type="expense",
        day_of_month=_future_day_this_month().day, active=True,
        next_run=_future_day_this_month(),
    ))
    db.commit()

    ov = auth_client.get("/budgets").json()
    assert float(ov["reserved_recurring"]) == 800000
    # sisa aman/hari = (2jt − 200rb belanja − 800rb rutin) ÷ hari tersisa, dibulatkan ke bawah
    assert ov["safe_to_spend"] == (2000000 - 200000 - 800000) // ov["days_left"]


def test_overview_exposes_unbudgeted_spent(auth_client):
    # T1.1/B2: belanja di kategori tanpa budget tidak boleh jadi titik buta.
    makan, hiburan = _cat_id(auth_client, "Makan"), _cat_id(auth_client, "Hiburan")
    auth_client.put("/budgets", json={"category_id": makan, "amount": 500000})
    auth_client.post("/transactions", json={"amount": 200000, "type": "expense", "category_id": makan})
    auth_client.post("/transactions", json={"amount": 300000, "type": "expense", "category_id": hiburan})

    ov = auth_client.get("/budgets").json()
    assert float(ov["unbudgeted_spent"]) == 300000


def test_projection_without_budget(auth_client):
    # T1.2/A5: rata-rata harian & proyeksi akhir bulan jalan walau tak ada budget.
    auth_client.post("/transactions", json={"amount": 300000, "type": "expense"})
    ov = auth_client.get("/budgets").json()
    assert ov["total_budget"] is None
    day, dim = ov["day_today"], ov["days_in_month"]
    assert ov["avg_daily_spend"] == 300000 // day
    assert ov["projected_month_total"] == 300000 * dim // day


def test_category_exhaust_day(auth_client):
    # T1.2/B3: proyeksi tanggal habis per kategori.
    makan = _makan_id(auth_client)
    auth_client.put("/budgets", json={"category_id": makan, "amount": 300000})
    auth_client.post("/transactions", json={"amount": 150000, "type": "expense", "category_id": makan})

    ov = auth_client.get("/budgets").json()
    cat = next(c for c in ov["categories"] if c["category_id"] == makan)
    assert cat["exhaust_day"] is not None
    assert ov["day_today"] <= cat["exhaust_day"] <= ov["days_in_month"]


def test_cycle_bounds_default_unchanged():
    # T3.4: day=1 harus identik dengan bulan kalender (regresi).
    from app.services.period import cycle_length, period_bounds
    s, e = period_bounds("2026-02", 1)
    clen = cycle_length("2026-02", 1)
    assert s.day == 1 and s.month == 2
    assert e.month == 2 and e.day == 28
    assert clen == 28


def test_cycle_bounds_custom_day():
    from app.services.period import cycle_length, period_bounds
    start, end = period_bounds("2026-07", 5)
    clen = cycle_length("2026-07", 5)
    assert (start.month, start.day) == (7, 5)
    assert (end.month, end.day) == (8, 4)  # sampai sebelum 5 Agu
    assert clen == 31  # 5 Jul .. 4 Agu


def test_cycle_default_is_calendar(auth_client):
    assert auth_client.get("/budgets/cycle").json()["cycle_start_day"] == 1


def test_custom_cycle_period_membership(auth_client):
    assert auth_client.put("/budgets/cycle", json={"cycle_start_day": 5}).status_code == 204
    assert auth_client.get("/budgets/cycle").json()["cycle_start_day"] == 5
    auth_client.put("/budgets", json={"category_id": None, "amount": 1000000})

    # 3 Juli → masih siklus yang mulai 5 Juni → period 2026-06
    auth_client.post("/transactions", json={"amount": 100000, "type": "expense",
                                            "occurred_at": "2026-07-03T05:00:00Z"})
    # 10 Juli → siklus yang mulai 5 Juli → period 2026-07
    auth_client.post("/transactions", json={"amount": 200000, "type": "expense",
                                            "occurred_at": "2026-07-10T05:00:00Z"})

    jun = auth_client.get("/budgets", params={"period": "2026-06"}).json()
    jul = auth_client.get("/budgets", params={"period": "2026-07"}).json()
    assert float(jun["total_spent"]) == 100000
    assert float(jul["total_spent"]) == 200000


def test_cycle_reset_to_calendar(auth_client):
    auth_client.put("/budgets/cycle", json={"cycle_start_day": 10})
    auth_client.put("/budgets/cycle", json={"cycle_start_day": 1})  # 1 = hapus setelan
    assert auth_client.get("/budgets/cycle").json()["cycle_start_day"] == 1


def test_due_period_review():
    # Review dipicu di awal siklus, mereview periode yang baru berakhir.
    from app.scheduler import due_period_review
    assert due_period_review(date(2026, 7, 5), 5) == "2026-06"  # siklus custom
    assert due_period_review(date(2026, 7, 10), 5) is None      # bukan awal siklus
    assert due_period_review(date(2026, 7, 1), 1) == "2026-06"  # default kalender
    assert due_period_review(date(2026, 1, 1), 1) == "2025-12"  # lintas tahun


def test_alerts_endpoint_readonly(auth_client):
    # T1.3: banner web memakai status saat ini, tanpa dedup (beda dari job harian).
    makan = _makan_id(auth_client)
    auth_client.put("/budgets", json={"category_id": makan, "amount": 100000})
    auth_client.post("/transactions", json={"amount": 85000, "type": "expense", "category_id": makan})

    first = auth_client.get("/budgets/alerts").json()["alerts"]
    assert any("80" in m or "sudah" in m for m in first)
    # panggil lagi → tetap tampil (read-only)
    assert auth_client.get("/budgets/alerts").json()["alerts"] == first


def test_preview_alerts_empty_when_under(auth_client):
    makan = _makan_id(auth_client)
    auth_client.put("/budgets", json={"category_id": makan, "amount": 100000})
    auth_client.post("/transactions", json={"amount": 50000, "type": "expense", "category_id": makan})
    assert auth_client.get("/budgets/alerts").json()["alerts"] == []  # 50% < 80%


def test_status_uses_exact_integer_comparison():
    from app.services.budget import _status

    assert _status(69999, 100000) == "ok"
    assert _status(70000, 100000) == "warn"      # exactly 70%
    assert _status(99999, 100000) == "warn"
    assert _status(100000, 100000) == "over"     # exactly 100%
    assert _status(150000, 100000) == "over"
    # a rounded percentage would call 696/1000 "70%" (69.6 rounds up); exactly it is still ok
    assert _status(696, 1000) == "ok"
    assert _status(700, 1000) == "warn"


def test_category_status_and_pct_at_the_boundaries(auth_client):
    makan = _makan_id(auth_client)
    auth_client.put("/budgets", json={"category_id": makan, "amount": 1000})
    auth_client.post("/transactions", json={"amount": 696, "type": "expense", "category_id": makan})
    cat = next(c for c in auth_client.get("/budgets").json()["categories"] if c["category_id"] == makan)
    assert cat["status"] == "ok" and cat["pct"] == 69   # pct rounds down, never up to 70
    auth_client.post("/transactions", json={"amount": 4, "type": "expense", "category_id": makan})
    cat = next(c for c in auth_client.get("/budgets").json()["categories"] if c["category_id"] == makan)
    assert cat["status"] == "warn" and cat["pct"] == 70
    auth_client.post("/transactions", json={"amount": 300, "type": "expense", "category_id": makan})
    cat = next(c for c in auth_client.get("/budgets").json()["categories"] if c["category_id"] == makan)
    assert cat["status"] == "over" and cat["pct"] == 100


def test_safe_to_spend_rounds_down(auth_client):
    auth_client.put("/budgets", json={"category_id": None, "amount": 1000003})
    auth_client.post("/transactions", json={"amount": 1, "type": "expense"})
    ov = auth_client.get("/budgets").json()
    remaining = 1000003 - 1 - ov["reserved_recurring"]
    assert ov["safe_to_spend"] == remaining // ov["days_left"]
    assert ov["safe_to_spend"] * ov["days_left"] <= remaining  # never promises more than there is

