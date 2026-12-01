"""M18 (Rencana), part A: the usual, expected income, the workspace, fill / copy, the close.

Periods are computed from today (`current_period`) so the tests do not rot: P0 is the
running period, P1 the one before it, and so on.
"""

from app.core.clock import now_local
from app.models import User
from app.services.period import current_period, prev_period
from app.services.usual import (
    complete_periods_before,
    usual_expense_by_category,
    usual_totals,
)


def _back(n: int) -> str:
    p = current_period(1)
    for _ in range(n):
        p = prev_period(p)
    return p


def _next(p: str) -> str:
    y, m = (int(x) for x in p.split("-"))
    return f"{y + 1:04d}-01" if m == 12 else f"{y:04d}-{m + 1:02d}"


def _cat(c, name):
    return next(x for x in c.get("/categories").json() if x["name"] == name)["id"]


def _tx(c, amount, period, type="expense", **kw):
    r = c.post(
        "/transactions",
        json={"amount": amount, "type": type, "occurred_at": f"{period}-15T12:00:00+07:00", **kw},
    )
    assert r.status_code == 201, r.text
    return r.json()


def _user_id(db):
    from sqlalchemy import select

    return db.scalar(select(User).order_by(User.id)).id


def _ws(c, period=None):
    r = c.get("/budgets/workspace", params={"period": period} if period else {})
    assert r.status_code == 200, r.text
    return r.json()


def _row(ws, cat_id):
    return next(r for r in ws["rows"] if r["category_id"] == cat_id)


# --- the usual -----------------------------------------------------------------

def test_usual_is_the_average_rounded_down(auth_client, db):
    makan = _cat(auth_client, "Makan")
    for n, amount in ((1, 100_001), (2, 100_000), (3, 100_000)):
        _tx(auth_client, amount, _back(n), category_id=makan)
    uid = _user_id(db)
    by_cat, used = usual_expense_by_category(db, uid, _back(0), 1)
    assert used == 3
    assert by_cat[makan] == 100_000  # 300 001 // 3
    assert usual_totals(db, uid, _back(0), 1) == (100_000, 0, 3)


def test_usual_skips_periods_before_the_first_row(auth_client, db):
    makan = _cat(auth_client, "Makan")
    _tx(auth_client, 90_000, _back(1), category_id=makan)  # the very first row
    uid = _user_id(db)
    assert complete_periods_before(db, uid, _back(0), 1) == [_back(1)]
    by_cat, used = usual_expense_by_category(db, uid, _back(0), 1)
    assert used == 1 and by_cat[makan] == 90_000  # not 30 000: no zero periods


def test_usual_never_counts_the_current_period(auth_client, db):
    makan = _cat(auth_client, "Makan")
    _tx(auth_client, 50_000, _back(2), category_id=makan)
    now = now_local().isoformat()
    auth_client.post(
        "/transactions",
        json={"amount": 999_000, "type": "expense", "category_id": makan, "occurred_at": now},
    )
    uid = _user_id(db)
    used = complete_periods_before(db, uid, _back(0), 1)
    assert _back(0) not in used and used == [_back(1), _back(2)]
    assert usual_expense_by_category(db, uid, _back(0), 1)[0][makan] == 25_000
    # asking for next period: the running one is unfinished, so it is skipped too
    assert complete_periods_before(db, uid, _next(_back(0)), 1) == [_back(1), _back(2)]


def test_usual_ignores_transfers_and_adjustments(auth_client, db):
    makan = _cat(auth_client, "Makan")
    _tx(auth_client, 60_000, _back(1), category_id=makan)
    accs = auth_client.get("/accounts").json()
    a = accs[0]["id"]
    b = auth_client.post("/accounts", json={"name": "B", "type": "bank", "balance": 0}).json()["id"]
    _tx(auth_client, 500_000, _back(1), type="transfer", account_id=a, dest_account_id=b)
    auth_client.post(f"/accounts/{a}/adjust", json={"balance": 123})
    uid = _user_id(db)
    assert usual_totals(db, uid, _back(0), 1) == (60_000, 0, 1)


def test_usual_with_no_rows_is_empty(auth_client, db):
    uid = _user_id(db)
    assert complete_periods_before(db, uid, _back(0), 1) == []
    assert usual_totals(db, uid, _back(0), 1) == (0, 0, 0)


# --- fill ----------------------------------------------------------------------

def _history(c):
    makan, jajan = _cat(c, "Makan"), _cat(c, "Jajan")
    for n, (m, j) in {1: (100_001, 10_000), 2: (100_000, 20_000), 3: (100_000, 31_000)}.items():
        _tx(c, m, _back(n), category_id=makan)
        _tx(c, j, _back(n), category_id=jajan)
    return makan, jajan


def test_fill_usual_for_the_period_writes_overrides(auth_client):
    makan, jajan = _history(auth_client)
    p = _back(0)
    r = auth_client.post("/budgets/fill", json={"period": p, "source": "usual", "scope": "period"})
    assert r.status_code == 200 and r.json() == {"count": 2, "period": p}
    ws = _ws(auth_client, p)
    assert _row(ws, makan)["plan"] == 100_000 and _row(ws, makan)["plan_source"] == "override"
    assert _row(ws, jajan)["plan"] == 20_333  # 61 000 // 3, down
    # only that period: the next one has no plan
    assert _row(_ws(auth_client, _next(p)), makan)["plan_source"] == "none"


def test_fill_usual_forever_writes_defaults(auth_client):
    makan, _ = _history(auth_client)
    p = _back(0)
    auth_client.post(
        "/budgets/fill",
        json={"period": p, "source": "usual", "scope": "forever", "category_ids": [makan]},
    )
    row = _row(_ws(auth_client, _next(p)), makan)
    assert row["plan"] == 100_000 and row["plan_source"] == "default"
    cats = {c["id"]: c for c in auth_client.get("/categories").json()}
    assert cats[makan]["monthly_budget"] == 100_000


def test_fill_with_a_foreign_category_writes_nothing(auth_client, make_client):
    makan, _ = _history(auth_client)
    auth_client.post("/admin/users", json={"username": "bob", "password": "bobpass123"})
    bob = make_client("bob", "bobpass123")
    foreign = _cat(bob, "Makan")  # bob's own Makan: not admin's
    r = auth_client.post(
        "/budgets/fill",
        json={"period": _back(0), "source": "usual", "scope": "period", "category_ids": [makan, foreign]},
    )
    assert r.status_code == 422 and r.json()["detail"] == "Kategori tidak ditemukan"
    assert _row(_ws(auth_client, _back(0)), makan)["plan_source"] == "none"  # nothing written


def test_fill_refuses_an_income_category(auth_client):
    _history(auth_client)
    income = next(c for c in auth_client.get("/categories").json() if c["type"] == "income")["id"]
    r = auth_client.post(
        "/budgets/fill",
        json={"period": _back(0), "source": "usual", "scope": "period", "category_ids": [income]},
    )
    assert r.status_code == 422


def test_fill_usual_without_history_is_422(auth_client):
    r = auth_client.post("/budgets/fill", json={"period": _back(0), "source": "usual", "scope": "period"})
    assert r.status_code == 422
    assert r.json()["detail"] == "Belum ada periode lengkap untuk dihitung rata-ratanya"


def test_copy_previous_copies_the_set_plan_not_the_rollover(auth_client):
    makan, jajan = _cat(auth_client, "Makan"), _cat(auth_client, "Jajan")
    p1, p0 = _back(1), _back(0)
    auth_client.put("/budgets", json={"category_id": makan, "amount": 400_000})  # default
    auth_client.put("/budgets", json={"category_id": jajan, "amount": 50_000, "period": p1})
    auth_client.patch(f"/categories/{makan}", json={"budget_rollover": True})
    r = auth_client.post("/budgets/fill", json={"period": p0, "source": "previous", "scope": "period"})
    assert r.status_code == 200
    ws = _ws(auth_client, p0)
    assert _row(ws, jajan)["plan"] == 50_000 and _row(ws, jajan)["plan_source"] == "override"
    # Makan has rollover: p1 plan 400 000, spent 0 -> its plan in p0 is 400 000 + 400 000
    # rollover; the copy wrote 400 000 (the set plan), rollover stays a separate part.
    assert _row(ws, makan)["plan_source"] == "override"
    assert _row(ws, makan)["rollover_amount"] == 400_000
    assert _row(ws, makan)["plan"] == 800_000
    # the typed limit and the default stay readable apart from the rollover
    assert _row(ws, makan)["base"] == 400_000 and _row(ws, makan)["default"] == 400_000
    assert _row(ws, jajan)["base"] == 50_000 and _row(ws, jajan)["default"] is None
    r = auth_client.post("/budgets/fill", json={"period": p0, "source": "previous", "scope": "period"})
    assert r.json()["count"] == 2  # only the two with a previous plan; the rest skipped


def test_single_cell_edit_for_this_period_only(auth_client):
    makan = _cat(auth_client, "Makan")
    p0, p1 = _back(0), _next(_back(0))
    auth_client.put("/budgets", json={"category_id": makan, "amount": 300_000})  # seterusnya
    auth_client.put("/budgets", json={"category_id": makan, "amount": 500_000, "period": p0})
    assert _row(_ws(auth_client, p0), makan)["plan"] == 500_000
    assert _row(_ws(auth_client, p1), makan)["plan"] == 300_000  # unchanged
    assert _row(_ws(auth_client, p1), makan)["plan_source"] == "default"


# --- expected income -----------------------------------------------------------

def test_expected_income_default_override_and_removal(auth_client):
    p0, p1 = _back(0), _next(_back(0))
    assert _ws(auth_client, p0)["expected_income_source"] == "none"
    assert auth_client.put("/budgets/expected-income", json={"amount": 5_000_000}).status_code == 204
    ws = _ws(auth_client, p0)
    assert (ws["expected_income"], ws["expected_income_source"]) == (5_000_000, "default")
    auth_client.put("/budgets/expected-income", json={"amount": 6_000_000, "period": p1})
    assert _ws(auth_client, p1)["expected_income"] == 6_000_000
    assert _ws(auth_client, p1)["expected_income_source"] == "period"
    assert _ws(auth_client, p0)["expected_income"] == 5_000_000
    auth_client.put("/budgets/expected-income", json={"amount": None, "period": p1})
    assert _ws(auth_client, p1)["expected_income_source"] == "default"
    auth_client.put("/budgets/expected-income", json={"amount": None})
    assert _ws(auth_client, p1)["expected_income_source"] == "none"


def test_expected_income_falls_back_to_the_usual(auth_client):
    for n, amount in ((1, 4_000_000), (2, 5_000_000)):
        _tx(auth_client, amount, _back(n), type="income")
    ws = _ws(auth_client, _back(0))
    assert (ws["expected_income"], ws["expected_income_source"]) == (4_500_000, "usual")


def test_expected_income_validation(auth_client):
    put = auth_client.put
    assert put("/budgets/expected-income", json={"amount": -1}).status_code == 422
    assert put("/budgets/expected-income", json={"amount": 10**15 + 1}).status_code == 422
    assert put("/budgets/expected-income", json={"amount": 1.5}).status_code == 422
    assert put("/budgets/expected-income", json={"amount": 0}).status_code == 204
    assert put("/budgets/expected-income", json={"amount": 5, "period": "2026-13"}).status_code == 422


def test_unallocated_is_income_minus_plan(auth_client):
    makan, jajan = _cat(auth_client, "Makan"), _cat(auth_client, "Jajan")
    p0 = _back(0)
    auth_client.put("/budgets/expected-income", json={"amount": 1_000_000})
    auth_client.put("/budgets", json={"category_id": makan, "amount": 700_000, "period": p0})
    auth_client.put("/budgets", json={"category_id": jajan, "amount": 500_000, "period": p0})
    ws = _ws(auth_client, p0)
    assert ws["total_plan"] == 1_200_000 and ws["goals_need"] == 0
    assert ws["unallocated"] == -200_000  # over the income: negative, not clamped


# --- workspace -----------------------------------------------------------------

def test_workspace_totals_unbudgeted_and_status(auth_client):
    makan, jajan, transport = (_cat(auth_client, n) for n in ("Makan", "Jajan", "Transport"))
    p0, p1 = _back(0), _back(1)
    _tx(auth_client, 200_000, p1, category_id=makan)
    _tx(auth_client, 80_000, p0, category_id=makan)
    _tx(auth_client, 150_000, p0, category_id=jajan)
    _tx(auth_client, 30_000, p0, category_id=transport)  # no plan
    _tx(auth_client, 7_000, p0)  # uncategorised
    auth_client.put("/budgets", json={"category_id": makan, "amount": 100_000, "period": p0})
    auth_client.put("/budgets", json={"category_id": jajan, "amount": 150_000, "period": p0})
    ws = _ws(auth_client, p0)
    assert _row(ws, makan)["status"] == "warn"  # 80% of the plan
    assert _row(ws, makan)["left"] == 20_000 and _row(ws, makan)["previous"] == 200_000
    assert _row(ws, jajan)["status"] == "over" and _row(ws, jajan)["left"] == 0
    assert _row(ws, transport)["status"] == "none" and _row(ws, transport)["left"] is None
    assert ws["unbudgeted"]["spent"] == 37_000  # Transport + uncategorised
    t = ws["total"]
    for key in ("usual", "previous", "spent", "plan", "left"):
        assert t[key] == sum(r[key] for r in ws["rows"] if r[key] is not None)
    assert t["left"] == 20_000  # Makan 20 000 + Jajan 0; Transport has no plan, so no "left"
    assert t["plan"] == ws["total_plan"] == 250_000
    assert ws["period"] == p0 and ws["next_period"] == _next(p0)
    assert ws["safe_per_day"] is not None  # the running period
    assert _ws(auth_client, _next(p0))["safe_per_day"] is None


def test_workspace_income_category_plans_drive_expected_income(auth_client):
    gaji = _cat(auth_client, "Gaji/Freelance")
    kiriman = _cat(auth_client, "Kiriman")
    makan = _cat(auth_client, "Makan")
    p0 = _back(0)
    _tx(auth_client, 5_000_000, p0, type="income", category_id=gaji)
    auth_client.put("/budgets", json={"category_id": gaji, "amount": 5_000_000})
    auth_client.put("/budgets", json={"category_id": kiriman, "amount": 1_000_000, "period": p0})
    auth_client.put("/budgets", json={"category_id": makan, "amount": 1_500_000})

    ws = _ws(auth_client, p0)
    assert ws["expected_income"] == 6_000_000
    assert ws["expected_income_source"] == "categories"
    assert ws["income_total"] == {"plan": 6_000_000, "received": 5_000_000}
    assert ws["unallocated"] == 4_500_000
    inc_by_id = {r["category_id"]: r for r in ws["income_rows"]}
    assert inc_by_id[gaji]["received"] == 5_000_000 and inc_by_id[gaji]["plan"] == 5_000_000
    assert inc_by_id[kiriman]["plan_source"] == "override" and inc_by_id[kiriman]["plan"] == 1_000_000


# --- period close --------------------------------------------------------------

def test_close_defaults_to_the_last_finished_period(auth_client):
    makan, jajan = _cat(auth_client, "Makan"), _cat(auth_client, "Jajan")
    p1 = _back(1)
    _tx(auth_client, 120_000, p1, category_id=makan)
    _tx(auth_client, 15_000, p1, category_id=jajan)  # spent, no plan
    _tx(auth_client, 4_000, p1)  # uncategorised
    _tx(auth_client, 3_000_000, p1, type="income")
    auth_client.put("/budgets", json={"category_id": makan, "amount": 100_000, "period": p1})
    auth_client.put("/budgets/expected-income", json={"amount": 2_500_000, "period": p1})
    r = auth_client.get("/plan/close")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["period"] == p1
    assert body["income"] == {"expected": 2_500_000, "expected_source": "period", "actual": 3_000_000}
    assert body["expense"] == {"plan": 100_000, "actual": 139_000}
    rows = {x["category_id"]: x for x in body["rows"]}
    assert rows[makan]["diff"] == -20_000
    assert rows[jajan]["plan"] is None and rows[jajan]["diff"] is None  # no limit: no difference
    assert body["unbudgeted_actual"] == 19_000
    assert body["goals"] == []
    # explicit period gives the same view
    assert auth_client.get("/plan/close", params={"period": p1}).json() == body


def test_close_refuses_a_running_period(auth_client):
    r = auth_client.get("/plan/close", params={"period": _back(0)})
    assert r.status_code == 422 and r.json()["detail"] == "Periode ini belum selesai"
    assert auth_client.get("/plan/close", params={"period": _next(_back(0))}).status_code == 422


def test_plan_endpoints_need_login(client):
    assert client.get("/plan/close").status_code == 401
    assert client.get("/budgets/workspace").status_code == 401
    assert client.post("/budgets/fill", json={}).status_code == 401
    assert client.put("/budgets/expected-income", json={"amount": 1}).status_code == 401
