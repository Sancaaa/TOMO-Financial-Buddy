"""Tests for M19 — Analitik and Insight (pages.md sections 3.7, 5 and 11)."""

from datetime import date, datetime, timedelta, timezone

from sqlalchemy import select

from app.core.clock import LOCAL_TZ
from app.models import Account, Category, RecurringTx, Transaction, User
from app.services.budget import set_budget
from app.services.digest import build_weekly_insight


def _cid(client, name: str) -> int:
    return next(c["id"] for c in client.get("/categories").json() if c["name"] == name)


def _acc(client, name: str, balance: int = 0) -> int:
    r = client.post("/accounts", json={"name": name, "type": "bank", "balance": balance})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _tx(client, amount: int, ttype: str, occurred_at: str, category_id=None, account_id=None, description=None):
    body = {"amount": amount, "type": ttype, "occurred_at": occurred_at}
    if category_id is not None:
        body["category_id"] = category_id
    if account_id is not None:
        body["account_id"] = account_id
    if description is not None:
        body["description"] = description
    r = client.post("/transactions", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def test_same_day_cutoff_for_unfinished_period(auth_client, monkeypatch):
    """An unfinished period is compared to the same day of the cycle (pages.md 5.1)."""
    fake_now = datetime(2026, 6, 10, 12, 0, tzinfo=LOCAL_TZ)
    monkeypatch.setattr("app.services.usual.now_local", lambda: fake_now)
    monkeypatch.setattr("app.services.period.now_local", lambda: fake_now)

    makan = _cid(auth_client, "Makan")
    # Prior two complete periods: 100k on day 5 (inside cutoff 10), 400k on day 20 (after cutoff 10)
    for m in ("2026-04", "2026-05"):
        _tx(auth_client, 100_000, "expense", f"{m}-05T05:00:00Z", makan)
        _tx(auth_client, 400_000, "expense", f"{m}-20T05:00:00Z", makan)
    # Current running period (day 10): spent 150k on day 4
    _tx(auth_client, 150_000, "expense", "2026-06-04T05:00:00Z", makan)

    s = auth_client.get("/analytics/summary", params={"month": "2026-06", "compare": "avg3"}).json()
    assert s["same_day_cutoff"] == 10
    assert s["baseline_periods"] == 2
    assert s["baseline_expense"] == 100_000  # day 20 (400k) excluded by same-day cutoff
    assert s["expense_delta_pct"] == 50  # (150k - 100k) / 100k


def test_savings_rate_and_fixed_vs_flexible(auth_client, db, uid):
    """Pin negative savings rate rounding (5.2) and fixed = recurring rows only (5.4, D7)."""
    makan = _cid(auth_client, "Makan")
    _tx(auth_client, 1_000_000, "income", "2026-05-02T05:00:00Z")
    _tx(auth_client, 1_000_000, "expense", "2026-05-05T05:00:00Z", makan)
    # Recurring expense row (source="recurring") counts as fixed
    db.add(
        Transaction(
            user_id=uid,
            amount=333_333,
            type="expense",
            category_id=makan,
            occurred_at=datetime(2026, 5, 6, 5, 0, tzinfo=timezone.utc),
            source="recurring",
        )
    )
    db.commit()

    s = auth_client.get("/analytics/summary", params={"month": "2026-05"}).json()
    assert s["total_income"] == 1_000_000
    assert s["total_expense"] == 1_333_333
    assert s["net"] == -333_333
    # percent(-333_333, 1_000_000) floors magnitude and keeps minus sign -> -33
    assert s["savings_rate"] == -33
    assert s["fixed_expense"] == 333_333
    assert s["flexible_expense"] == 1_000_000
    assert s["fixed_pct"] == 24  # 333_333 * 100 // 1_333_333
    assert s["flexible_pct"] == 75

    # Zero income -> savings_rate is None
    s0 = auth_client.get("/analytics/summary", params={"month": "2026-04"}).json()
    assert s0["savings_rate"] is None


def test_compare_modes_and_range_validation(auth_client):
    makan = _cid(auth_client, "Makan")
    _tx(auth_client, 200_000, "expense", "2025-05-10T05:00:00Z", makan)  # last year
    _tx(auth_client, 100_000, "expense", "2026-04-10T05:00:00Z", makan)  # prev
    _tx(auth_client, 150_000, "expense", "2026-05-10T05:00:00Z", makan)  # current

    prev = auth_client.get("/analytics/summary", params={"month": "2026-05", "compare": "prev"}).json()
    assert prev["baseline_expense"] == 100_000
    assert prev["expense_delta_pct"] == 50

    ly = auth_client.get("/analytics/summary", params={"month": "2026-05", "compare": "last_year"}).json()
    assert ly["baseline_expense"] == 200_000
    assert ly["expense_delta_pct"] == -25

    # month and from/to together -> 422
    bad = auth_client.get(
        "/analytics/summary", params={"month": "2026-05", "from": "2026-05-01", "to": "2026-05-15"}
    )
    assert bad.status_code == 422

    # free range works
    rng = auth_client.get(
        "/analytics/summary", params={"from": "2026-05-01", "to": "2026-05-15", "compare": "prev"}
    )
    assert rng.status_code == 200
    assert rng.json()["total_expense"] == 150_000


def test_matrix_cells_equal_riwayat_totals(auth_client):
    """M19 Done when: a matrix cell equals Riwayat's total for that category and period."""
    makan = _cid(auth_client, "Makan")
    jajan = _cid(auth_client, "Jajan")
    _tx(auth_client, 45_000, "expense", "2026-03-10T05:00:00Z", makan)
    _tx(auth_client, 55_000, "expense", "2026-03-15T05:00:00Z", makan)
    _tx(auth_client, 30_000, "expense", "2026-04-08T05:00:00Z", jajan)
    _tx(auth_client, 120_000, "expense", "2026-05-12T05:00:00Z", makan)

    mat = auth_client.get("/analytics/category-matrix", params={"month": "2026-05", "periods": 6}).json()
    assert mat["periods_with_data"] == 3
    makan_row = next(r for r in mat["rows"] if r["category_id"] == makan)
    for cell in makan_row["cells"]:
        txs = auth_client.get(
            "/transactions", params={"month": cell["month"], "category_id": makan}
        ).json()
        assert cell["amount"] == txs["total_out"]


def test_cashflow_and_net_worth_over_time(auth_client):
    """Net worth per period uses computed balances of non-archived accounts (pages.md 5.3)."""
    bca = _acc(auth_client, "BCA", balance=1_000_000)
    old = _acc(auth_client, "Lama", balance=500_000)
    # Archive `old`: excluded from net worth over time per pages.md 5.3
    auth_client.patch(f"/accounts/{old}", json={"archived": True})

    makan = _cid(auth_client, "Makan")
    _tx(auth_client, 2_000_000, "income", "2026-04-05T05:00:00Z", account_id=bca)
    _tx(auth_client, 500_000, "expense", "2026-04-10T05:00:00Z", makan, account_id=bca)
    _tx(auth_client, 1_000_000, "income", "2026-05-05T05:00:00Z", account_id=bca)
    _tx(auth_client, 800_000, "expense", "2026-05-10T05:00:00Z", makan, account_id=bca)

    cf = auth_client.get("/analytics/cashflow", params={"month": "2026-05", "periods": 3}).json()
    pts = {p["month"]: p for p in cf["points"]}
    assert pts["2026-03"]["net_worth"] == 1_000_000  # opening balance of BCA only
    assert pts["2026-04"]["net"] == 1_500_000
    assert pts["2026-04"]["savings_rate"] == 75
    assert pts["2026-04"]["net_worth"] == 2_500_000
    assert pts["2026-05"]["net"] == 200_000
    assert pts["2026-05"]["savings_rate"] == 20
    assert pts["2026-05"]["net_worth"] == 2_700_000


def test_patterns_unusual_and_rising_thresholds(auth_client, db, uid):
    """D6 thresholds: unusual >= 3x median & >= 100k; rising >= +30% & >= +100k."""
    jajan = _cid(auth_client, "Jajan")
    makan = _cid(auth_client, "Makan")
    # 3 complete periods (Feb, Mar, Apr): Jajan has small 25k purchases (median 25k), total 100k/period
    for m in ("2026-02", "2026-03", "2026-04"):
        for d in (2, 8, 14, 20):
            _tx(auth_client, 25_000, "expense", f"{m}-{d:02d}T05:00:00Z", jajan)
        _tx(auth_client, 50_000, "expense", f"{m}-10T05:00:00Z", makan)

    # In May:
    # - Jajan has a 250k transaction (>= 3x25k=75k AND >= 100k -> UNUSUAL)
    # - Jajan also has a 90k transaction (>= 3x25k but < 100k -> NOT unusual)
    # - Total Jajan = 340k vs usual 100k -> delta +240k >= 100k, +240% >= 30% -> RISING
    # - Makan = 90k vs usual 50k -> +80% >= 30%, but delta +40k < 100k -> NOT rising
    _tx(auth_client, 250_000, "expense", "2026-05-05T05:00:00Z", jajan, description="Kue ulang tahun")
    _tx(auth_client, 90_000, "expense", "2026-05-06T05:00:00Z", jajan, description="Kopi rame")
    _tx(auth_client, 90_000, "expense", "2026-05-07T05:00:00Z", makan)

    # New subscription created in May
    db.add(
        RecurringTx(
            user_id=uid,
            amount=54_000,
            type="expense",
            category_id=jajan,
            description="Spotify",
            frequency="monthly",
            day_of_month=10,
            next_run=date(2026, 6, 10),
            created_at=datetime(2026, 5, 10, 5, 0, tzinfo=timezone.utc),
        )
    )
    db.commit()

    pat = auth_client.get("/analytics/patterns", params={"month": "2026-05"}).json()
    assert pat["unusual_periods_used"] == 3
    assert len(pat["unusual"]) == 1
    assert pat["unusual"][0]["amount"] == 250_000
    assert pat["unusual"][0]["category_median"] == 25_000
    assert pat["unusual"][0]["ratio_tenths"] == 100  # 10.0x

    assert len(pat["rising_categories"]) == 1
    assert pat["rising_categories"][0]["name"] == "Jajan"
    assert pat["rising_categories"][0]["delta"] == 240_000
    assert pat["rising_categories"][0]["pct"] == 240

    assert len(pat["new_subscriptions"]) == 1
    assert pat["new_subscriptions"][0]["description"] == "Spotify"


def test_heatmap_budget_reference_and_levels(auth_client, db, uid):
    """Calendar uses absolute daily reference levels (pages.md 8.4)."""
    set_budget(db, None, 3_100_000, uid, None)  # May has 31 days -> ref_daily = 100_000
    makan = _cid(auth_client, "Makan")
    _tx(auth_client, 40_000, "expense", "2026-05-02T05:00:00Z", makan)   # <= 50k -> level 1
    _tx(auth_client, 80_000, "expense", "2026-05-03T05:00:00Z", makan)   # <= 100k -> level 2
    _tx(auth_client, 140_000, "expense", "2026-05-04T05:00:00Z", makan)  # <= 150k -> level 3
    _tx(auth_client, 200_000, "expense", "2026-05-05T05:00:00Z", makan)  # > 150k -> level 4

    h = auth_client.get("/analytics/heatmap", params={"month": "2026-05"}).json()
    assert h["reference_source"] == "budget"
    assert h["reference_daily"] == 100_000
    assert h["thresholds"] == [50_000, 100_000, 150_000]
    levels = {d["date"]: d["level"] for d in h["days"]}
    assert levels["2026-05-01"] == 0
    assert levels["2026-05-02"] == 1
    assert levels["2026-05-03"] == 2
    assert levels["2026-05-04"] == 3
    assert levels["2026-05-05"] == 4


def test_trend_granularities_and_year_report(auth_client):
    makan = _cid(auth_client, "Makan")
    _tx(auth_client, 50_000, "expense", "2026-03-10T05:00:00Z", makan)
    _tx(auth_client, 200_000, "expense", "2026-07-12T05:00:00Z", makan)

    day_pts = auth_client.get("/analytics/trend", params={"month": "2026-07", "by": "day"}).json()["points"]
    assert len(day_pts) == 31
    assert sum(p["expense"] for p in day_pts) == 200_000

    week_pts = auth_client.get("/analytics/trend", params={"month": "2026-07", "by": "week"}).json()["points"]
    assert sum(p["expense"] for p in week_pts) == 200_000

    year_pts = auth_client.get("/analytics/trend", params={"month": "2026-07", "by": "year"}).json()["points"]
    assert any(p["month"] == "2026" and p["expense"] == 250_000 for p in year_pts)

    yr = auth_client.get("/analytics/year", params={"year": 2026}).json()
    assert yr["year"] == 2026
    assert yr["total_expense"] == 250_000
    assert yr["periods_with_data"] == 2
    assert yr["busiest_period"]["month"] == "2026-07"
    notes = {m["month"]: m["season_note"] for m in yr["months"]}
    assert notes["2026-03"] == "Lebaran"
    assert notes["2026-07"] == "Tahun ajaran baru"
    assert notes["2026-12"] == "Libur akhir tahun"


def test_insights_shared_between_web_bot_and_close(auth_client, db, uid):
    """M19 Done when: bot's weekly insight and the web show the same sentences; close gets highlights."""
    makan = _cid(auth_client, "Makan")
    set_budget(db, makan, 100_000, uid, None)

    now = datetime.now(LOCAL_TZ)
    # Spend over budget in current period so a warning insight is guaranteed
    # (avoid `now - 1 day`: on the 1st of a month that lands in the previous cycle)
    _tx(auth_client, 250_000, "expense", now.isoformat(), makan)

    web_ins = auth_client.get("/analytics/insights").json()
    assert len(web_ins["items"]) >= 1
    first_sentence = web_ins["items"][0]["text"]
    assert "Makan" in first_sentence

    bot_msg = build_weekly_insight(db, now, uid)
    assert first_sentence in bot_msg

    # Finished period close carries highlights too
    prev_m = f"{now.year - 1}-12" if now.month == 1 else f"{now.year:04d}-{now.month - 1:02d}"
    _tx(auth_client, 300_000, "expense", f"{prev_m}-10T05:00:00Z", makan)
    close = auth_client.get("/plan/close", params={"period": prev_m}).json()
    assert len(close["highlights"]) >= 1
    assert any("Makan" in h["text"] for h in close["highlights"])


def test_accounts_overview_includes_usual_delta(auth_client):
    """Deferred from M17 to M19: account cards carry change against the usual."""
    bca = _acc(auth_client, "BCA", balance=1_000_000)
    makan = _cid(auth_client, "Makan")
    _tx(auth_client, 200_000, "expense", "2026-03-10T05:00:00Z", makan, account_id=bca)
    _tx(auth_client, 200_000, "expense", "2026-04-10T05:00:00Z", makan, account_id=bca)
    _tx(auth_client, 300_000, "expense", "2026-05-10T05:00:00Z", makan, account_id=bca)

    ov = auth_client.get("/accounts/overview", params={"month": "2026-05"}).json()
    assert ov["usual_periods"] == 2
    card = next(a for a in ov["accounts"] if a["id"] == bca)
    assert card["usual_expense"] == 200_000
    assert card["usual_delta_pct"] == 50


def test_analytics_ownership_blocks_foreign_ids(auth_client, db):
    """Passing another user's account_id or category_id must be refused with 422."""
    other = User(username="tetangga", password_hash="x", is_admin=False)
    db.add(other)
    db.flush()
    foreign_acc = Account(user_id=other.id, name="Rahasia", type="bank", opening_balance=0)
    foreign_cat = Category(user_id=other.id, name="Rahasia", type="expense")
    db.add_all([foreign_acc, foreign_cat])
    db.commit()

    assert auth_client.get("/analytics/summary", params={"account_id": foreign_acc.id}).status_code == 422
    assert auth_client.get("/analytics/trend", params={"category_id": foreign_cat.id}).status_code == 422
    assert auth_client.get("/analytics/category-matrix", params={"account_id": foreign_acc.id}).status_code == 422
    assert auth_client.get("/analytics/cashflow", params={"account_id": foreign_acc.id}).status_code == 422
    assert auth_client.get("/analytics/patterns", params={"account_id": foreign_acc.id}).status_code == 422
    assert auth_client.get("/analytics/year", params={"account_id": foreign_acc.id}).status_code == 422


def test_summary_income_per_category(auth_client):
    """GET /analytics/summary breaks down income by category with exact integer shares."""
    gaji = _cid(auth_client, "Gaji/Freelance")
    kiriman = _cid(auth_client, "Kiriman")
    _tx(auth_client, 7_500_000, "income", "2026-05-01T05:00:00Z", gaji)
    _tx(auth_client, 2_500_000, "income", "2026-05-10T05:00:00Z", kiriman)

    s = auth_client.get("/analytics/summary", params={"month": "2026-05"}).json()
    inc = s["income_per_category"]
    assert [(c["name"], c["total"], c["share_pct"]) for c in inc] == [
        ("Gaji/Freelance", 7_500_000, 75),
        ("Kiriman", 2_500_000, 25),
    ]
