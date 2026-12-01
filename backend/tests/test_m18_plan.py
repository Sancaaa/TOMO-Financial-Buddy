"""M18 (Rencana), part B: recurring frequencies and installments, goals, forecast, emergency fund.

Dates come from today (`now_local`) so the tests do not rot.
"""

from datetime import date, datetime, time, timedelta

from sqlalchemy import select

from app.core.clock import LOCAL_TZ, now_local
from app.models import Account, GoalDeposit, RecurringTx, SavingGoal, Transaction, User
from app.services.period import add_periods, current_period, cycle_length, prev_period
from app.services.recurring import next_after, occurrences, run_due_recurring


def _back(n: int) -> str:
    return add_periods(current_period(1), -n)


def _uid(db):
    return db.scalar(select(User).order_by(User.id)).id


def _item(db, **kw) -> RecurringTx:
    defaults = dict(user_id=_uid(db), amount=100_000, type="expense", description="Tagihan",
                    day_of_month=1, next_run=date(2026, 1, 1))
    defaults.update(kw)
    r = RecurringTx(**defaults)
    db.add(r)
    db.commit()
    return r


def _cash(c) -> int:
    return c.get("/accounts").json()[0]["id"]


def _tx(c, amount, period, type="expense", **kw):
    kw.setdefault("account_id", _cash(c))  # a row without an account moves no saldo
    r = c.post(
        "/transactions",
        json={"amount": amount, "type": type, "occurred_at": f"{period}-15T12:00:00+07:00", **kw},
    )
    assert r.status_code == 201, r.text
    return r.json()


def _deposit(db, goal_id, amount, period, day=15):
    at = datetime.combine(date(int(period[:4]), int(period[5:]), day), time(12), tzinfo=LOCAL_TZ)
    db.add(GoalDeposit(user_id=_uid(db), goal_id=goal_id, amount=amount, occurred_at=at))
    db.commit()


# --- the schedule --------------------------------------------------------------

def test_weekly_occurrences_five_mondays(db):
    # 2026-11 has five Mondays: 2, 9, 16, 23, 30
    r = _item(db, frequency="weekly", weekday=0, next_run=date(2026, 11, 2))
    got = occurrences(r, date(2026, 11, 1), date(2026, 11, 30))
    assert got == [date(2026, 11, d) for d in (2, 9, 16, 23, 30)]


def test_monthly_day_28_and_yearly(db):
    r = _item(db, day_of_month=28, next_run=date(2026, 1, 28))
    assert next_after(r, date(2026, 1, 28)) == date(2026, 2, 28)
    assert occurrences(r, date(2026, 1, 1), date(2026, 4, 30)) == [
        date(2026, 1, 28), date(2026, 2, 28), date(2026, 3, 28), date(2026, 4, 28)
    ]
    y = _item(db, frequency="yearly", month=3, day_of_month=15, next_run=date(2026, 3, 15))
    assert occurrences(y, date(2026, 1, 1), date(2028, 12, 31)) == [
        date(2026, 3, 15), date(2027, 3, 15), date(2028, 3, 15)
    ]
    assert occurrences(y, date(2026, 4, 1), date(2027, 2, 1)) == []


def test_inactive_item_has_no_occurrences(db):
    r = _item(db, active=False, next_run=date(2026, 11, 2))
    assert occurrences(r, date(2026, 11, 1), date(2026, 12, 31)) == []


def test_installment_of_12_runs_exactly_12_times_then_stops(db):
    start = date(2026, 1, 10)
    r = _item(db, day_of_month=10, next_run=start, ends_after=12)
    month = start
    for _ in range(14):  # the daily job over 14 months
        assert run_due_recurring(db, month) in (0, 1)
        month = date(month.year + (month.month // 12), month.month % 12 + 1, 10)
    db.refresh(r)
    txs = db.scalars(select(Transaction).where(Transaction.source == "recurring")).all()
    assert len(txs) == 12 and r.runs_done == 12
    assert r.active is False
    assert run_due_recurring(db, date(2030, 1, 1)) == 0


def test_end_date_installment_stops_after_the_date(db):
    r = _item(db, frequency="weekly", weekday=0, next_run=date(2026, 3, 2), end_date=date(2026, 3, 20))
    # Mondays 2, 9, 16 fit; 23 is after the end
    assert run_due_recurring(db, date(2026, 6, 1)) == 3
    db.refresh(r)
    assert r.active is False and r.runs_done == 3


def test_recurring_api_installment_numbers_and_validation(auth_client):
    c = auth_client
    r = c.post("/recurring", json={"amount": 250_000, "description": "Cicilan HP",
                                   "day_of_month": 5, "ends_after": 12})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["is_installment"] is True
    assert body["payments_total"] == 12 and body["payments_left"] == 12
    assert body["remaining_amount"] == 3_000_000

    open_ended = c.post("/recurring", json={"amount": 50_000, "day_of_month": 5}).json()
    assert open_ended["is_installment"] is False
    assert open_ended["payments_total"] is None and open_ended["remaining_amount"] is None

    both = c.post("/recurring", json={"amount": 1, "ends_after": 3, "end_date": "2099-01-01"})
    assert both.status_code == 422
    assert c.post("/recurring", json={"amount": 1, "frequency": "weekly"}).status_code == 422
    assert c.post("/recurring", json={"amount": 1, "frequency": "yearly"}).status_code == 422
    assert c.post("/recurring", json={"amount": 1, "ends_after": 601}).status_code == 422
    assert c.post("/recurring", json={"amount": 1, "end_date": "2000-01-01"}).status_code == 422

    weekly = c.post("/recurring", json={"amount": 1, "frequency": "weekly", "weekday": 2})
    assert weekly.status_code == 201
    nxt = date.fromisoformat(weekly.json()["next_run"])
    assert nxt.weekday() == 2 and 0 <= (nxt - now_local().date()).days < 7

    # Omitted category_id defaults to "Lainnya" of the matching type
    lainnya_exp = next(x["id"] for x in c.get("/categories", params={"type": "expense"}).json() if x["name"] == "Lainnya")
    assert body["category_id"] == lainnya_exp
    inc = c.post("/recurring", json={"amount": 1_000_000, "type": "income", "day_of_month": 1}).json()
    lainnya_inc = next(x["id"] for x in c.get("/categories", params={"type": "income"}).json() if x["name"] == "Lainnya")
    assert inc["category_id"] == lainnya_inc

    # Custom day-interval (e.g. 28-day data plan): 1 Dec -> 29 Dec -> 26 Jan
    assert c.post("/recurring", json={"amount": 100_000, "frequency": "interval"}).status_code == 422
    kuota = c.post(
        "/recurring",
        json={
            "amount": 100_000,
            "description": "Kuota 28 hari",
            "frequency": "interval",
            "interval_days": 28,
            "start_date": "2026-12-01",
        },
    )
    assert kuota.status_code == 201, kuota.text
    kdata = kuota.json()
    assert kdata["frequency"] == "interval" and kdata["interval_days"] == 28
    assert date.fromisoformat(kdata["next_run"]) >= now_local().date()


def test_interval_schedule_steps_exact_days(db):
    from app.services.recurring import first_run_for, occurrences

    # Anchor 1 Dec with 28-day cadence: on 2 Dec next run is 29 Dec
    assert first_run_for("interval", date(2026, 12, 2), 1, None, None, 28, date(2026, 12, 1)) == date(2026, 12, 29)
    item = _item(db, frequency="interval", interval_days=28, next_run=date(2026, 12, 1))
    dates = occurrences(item, date(2026, 12, 1), date(2027, 2, 1))
    assert dates == [date(2026, 12, 1), date(2026, 12, 29), date(2027, 1, 26)]


def test_payments_left_counts_down_and_end_date_total(db):
    r = _item(db, amount=300_000, ends_after=5, runs_done=2, next_run=date(2026, 3, 1))
    from app.api.recurring import _to_out

    out = _to_out(r)
    assert (out.payments_total, out.payments_left, out.remaining_amount) == (5, 3, 900_000)
    e = _item(db, end_date=date(2026, 6, 15), next_run=date(2026, 3, 1), day_of_month=1, runs_done=1)
    out = _to_out(e)  # runs done 1, then Mar, Apr, May, Jun = 4 more
    assert out.payments_total == 5 and out.payments_left == 4


def test_upcoming_sorted_with_installment_label(auth_client, db):
    today = now_local().date()
    _item(db, description="Cicilan", next_run=today + timedelta(days=3), day_of_month=1,
          frequency="weekly", weekday=(today + timedelta(days=3)).weekday(),
          ends_after=12, runs_done=2, amount=200_000)
    _item(db, description="Gaji", type="income", next_run=today + timedelta(days=1),
          frequency="weekly", weekday=(today + timedelta(days=1)).weekday(), amount=900_000)
    rows = auth_client.get("/recurring/upcoming", params={"days": 10}).json()
    dates = [r["date"] for r in rows]
    assert dates == sorted(dates)
    first_cicilan = next(r for r in rows if r["description"] == "Cicilan")
    assert first_cicilan["installment"] == "ke-3 dari 12"
    cicilan = [r["installment"] for r in rows if r["description"] == "Cicilan"]
    assert cicilan == ["ke-3 dari 12", "ke-4 dari 12"][: len(cicilan)] and cicilan
    gaji = next(r for r in rows if r["description"] == "Gaji")
    assert gaji["type"] == "income" and gaji["installment"] is None
    assert auth_client.get("/recurring/upcoming", params={"days": 121}).status_code == 422
    assert auth_client.get("/recurring/upcoming", params={"days": 0}).status_code == 422


def test_safe_to_spend_counts_a_weekly_bill_every_time(auth_client, db):
    today = now_local().date()
    ov = auth_client.get("/budgets").json()
    end = date.fromisoformat(auth_client.get("/budgets/cycle").json()["end"])
    _item(db, amount=10_000, frequency="weekly", weekday=today.weekday(), next_run=today)
    expected = len(range(0, (end - today).days + 1, 7)) * 10_000
    assert auth_client.put("/budgets", json={"amount": 50_000_000}).status_code == 204
    got = auth_client.get("/budgets").json()
    assert got["reserved_recurring"] == expected
    assert ov["reserved_recurring"] == 0


# --- goals ---------------------------------------------------------------------

def _goal(c, **kw):
    r = c.post("/goals", json={"name": "Lebaran", "target_amount": 3_000_000, **kw})
    assert r.status_code == 201, r.text
    return r.json()


def test_need_per_period_floors_and_last_period_is_the_remainder(auth_client):
    target = add_periods(current_period(1), 2)  # three periods: this one and the next two
    day = date(int(target[:4]), int(target[5:]), 10).isoformat()
    g = _goal(auth_client, target_date=day, target_amount=1_000_000)
    assert g["periods_left"] == 3 and g["remaining"] == 1_000_000
    assert g["need_per_period"] == 333_333  # floor
    last = _goal(auth_client, target_date=now_local().date().isoformat(), target_amount=1_000_000)
    assert last["periods_left"] == 1 and last["need_per_period"] == 1_000_000
    past = _goal(auth_client, target_date="2020-01-01", target_amount=500)
    assert past["periods_left"] == 1 and past["need_per_period"] == 500
    nodate = _goal(auth_client)
    assert nodate["periods_left"] is None and nodate["need_per_period"] is None
    assert nodate["kind"] == "tabungan" and nodate["priority"] == 2
    assert nodate["reserve_in_safe"] is False


def test_pace_and_eta_from_three_complete_periods(auth_client, db):
    makan = next(x for x in auth_client.get("/categories").json() if x["name"] == "Makan")["id"]
    for n in (1, 2, 3):  # three complete periods exist
        _tx(auth_client, 10_000, _back(n), category_id=makan)
    g = _goal(auth_client, target_amount=1_000_000)
    assert g["pace"] is None and g["eta_period"] is None  # nothing deposited yet
    _made_in(db, g["id"], _back(3))  # the goal existed in all three periods
    for n, amount in ((1, 100_000), (2, 100_000), (3, 100_001)):
        _deposit(db, g["id"], amount, _back(n))
    got = next(x for x in auth_client.get("/goals").json() if x["id"] == g["id"])
    assert got["pace"] == 100_000  # 300 001 // 3
    # remaining 1 000 000 (counter is 0): k = ceil(1 000 000 / 100 000) = 10, running period is k = 1
    assert got["eta_period"] == add_periods(current_period(1), 9)
    assert got["eta_label"].endswith(got["eta_period"][:4])


def _made_in(db, goal_id, period):
    """Pretend the goal was created on the 1st of `period` (tests deposit into the past)."""
    goal = db.get(SavingGoal, goal_id)
    goal.created_at = datetime.combine(
        date(int(period[:4]), int(period[5:]), 1), time(9), tzinfo=LOCAL_TZ
    )
    db.commit()


def test_pace_counts_only_periods_the_goal_existed_in(auth_client, db):
    makan = next(x for x in auth_client.get("/categories").json() if x["name"] == "Makan")["id"]
    for n in (1, 2, 3):  # three complete periods of history
        _tx(auth_client, 10_000, _back(n), category_id=makan)
    g = _goal(auth_client, target_amount=1_000_000)
    _made_in(db, g["id"], _back(1))  # made last period: one complete period to look at
    _deposit(db, g["id"], 200_000, _back(1))
    got = next(x for x in auth_client.get("/goals").json() if x["id"] == g["id"])
    # 200 000 over the one period it existed in, not 200 000 // 3
    assert got["pace"] == 200_000


def test_eta_is_the_running_period_when_reached(auth_client, db):
    g = _goal(auth_client, target_amount=1_000, saved_amount=1_000)
    assert g["eta_period"] == current_period(1) and g["remaining"] == 0
    assert g["need_per_period"] is None  # no date


def test_deposits_endpoint_and_ownership(auth_client, db, make_client):
    g = _goal(auth_client)
    assert auth_client.post(f"/goals/{g['id']}/contribute", json={"amount": 200_000}).status_code == 200
    assert auth_client.post(f"/goals/{g['id']}/contribute", json={"amount": -50_000}).status_code == 200
    rows = auth_client.get(f"/goals/{g['id']}/deposits").json()
    assert [r["amount"] for r in rows] == [-50_000, 200_000]  # newest first
    assert rows[0]["transaction_id"] is None
    assert auth_client.get("/goals").json()[0]["deposited_this_period"] == 150_000

    # withdrawing more than is saved is capped, so only 150 000 comes out
    auth_client.post(f"/goals/{g['id']}/contribute", json={"amount": -999_999})
    assert auth_client.get(f"/goals/{g['id']}/deposits").json()[0]["amount"] == -150_000

    assert auth_client.get("/goals/99999/deposits").status_code == 404
    r = auth_client.post("/admin/users", json={"username": "bob", "password": "bobpass123"})
    assert r.status_code == 201, r.text
    bob = make_client("bob", "bobpass123")
    assert bob.get(f"/goals/{g['id']}/deposits").status_code == 404
    assert bob.get("/goals").json() == []


def test_linked_goal_deposit_keeps_the_transaction_id(auth_client):
    src = auth_client.get("/accounts").json()[0]["id"]
    sav = auth_client.post("/accounts", json={"name": "Tabungan", "type": "bank"}).json()["id"]
    g = _goal(auth_client, account_id=sav)
    r = auth_client.post(f"/goals/{g['id']}/contribute",
                         json={"amount": 100_000, "from_account_id": src})
    assert r.status_code == 200, r.text
    rows = auth_client.get(f"/goals/{g['id']}/deposits").json()
    assert len(rows) == 1 and rows[0]["amount"] == 100_000 and rows[0]["transaction_id"]


def test_reserve_lowers_safe_to_spend_by_need_minus_deposited(auth_client, db):
    assert auth_client.put("/budgets", json={"amount": 30_000_000}).status_code == 204
    before = auth_client.get("/budgets").json()
    target = add_periods(current_period(1), 2)
    g = _goal(auth_client, kind="sisihan", target_amount=900_000, target_date=f"{target}-10")
    assert g["reserve_in_safe"] is True and g["need_per_period"] == 300_000
    ov = auth_client.get("/budgets").json()
    assert ov["reserved_goals"] == 300_000
    left = before["total_budget"] - before["total_spent"] - before["reserved_recurring"] - 300_000
    assert ov["safe_to_spend"] == left // ov["days_left"]
    assert ov["safe_to_spend"] < before["safe_to_spend"]

    # 100 000 deposited this period: only the rest is held back
    _deposit(db, g["id"], 100_000, current_period(1), day=1)
    assert auth_client.get("/budgets").json()["reserved_goals"] == 200_000
    # switching it off removes the hold
    assert auth_client.patch(f"/goals/{g['id']}", json={"reserve_in_safe": False}).status_code == 200
    assert auth_client.get("/budgets/safe-to-spend").json()["reserved_goals"] == 0


def test_workspace_goals_need_and_unallocated(auth_client, db):
    assert auth_client.put("/budgets/expected-income", json={"amount": 5_000_000}).status_code == 204
    target = add_periods(current_period(1), 1)  # this period and the next
    _goal(auth_client, name="Asuransi", kind="sisihan", target_amount=1_000_001,
          target_date=f"{target}-10")
    _goal(auth_client, name="Tanpa tanggal")
    ws = auth_client.get("/budgets/workspace").json()
    assert ws["goals_need"] == 500_000  # 1 000 001 // 2
    assert ws["unallocated"] == 5_000_000 - ws["total_plan"] - 500_000
    assert [g["name"] for g in ws["goals"]] == ["Asuransi"]
    assert ws["goals"][0] == {"goal_id": ws["goals"][0]["goal_id"], "name": "Asuransi",
                              "kind": "sisihan", "need": 500_000, "deposited": 0}
    # seen from next period only one is left, so the whole remainder
    nxt = auth_client.get("/budgets/workspace", params={"period": target}).json()
    assert nxt["goals_need"] == 1_000_001


def test_period_close_lists_goal_deposits(auth_client, db):
    makan = next(x for x in auth_client.get("/categories").json() if x["name"] == "Makan")["id"]
    _tx(auth_client, 10_000, _back(1), category_id=makan)
    g = _goal(auth_client, kind="sisihan", target_amount=600_000,
              target_date=f"{add_periods(current_period(1), 2)}-10")
    _deposit(db, g["id"], 70_000, _back(1))
    close = auth_client.get("/plan/close", params={"period": _back(1)}).json()
    assert close["goals"] == [{"goal_id": g["id"], "name": "Lebaran", "kind": "sisihan",
                               "need": 200_000, "deposited": 70_000}]


# --- forecast ------------------------------------------------------------------

def _history_with_flexible_50k(c, db):
    """Three complete periods of exactly 50 000/day flexible spending, and a saldo of 1 000 000."""
    total = 0
    for n in (1, 2, 3):
        p = _back(n)
        amount = 50_000 * cycle_length(p, 1)
        _tx(c, amount, p)
        total += amount
    _tx(c, total + 1_000_000, _back(3), type="income")


def test_forecast_first_below_zero_matches_a_hand_example(auth_client, db):
    _history_with_flexible_50k(auth_client, db)
    today = now_local().date()
    bill = today + timedelta(days=5)
    _item(db, amount=400_000, description="Servis", frequency="weekly", weekday=bill.weekday(),
          next_run=bill, ends_after=1)
    f = auth_client.get("/plan/forecast").json()
    assert f["start_balance"] == 1_000_000
    assert f["flexible_per_day"] == 50_000 and f["periods_used"] == 3
    assert len(f["points"]) == 90 and len(f["past"]) == 30
    assert f["points"][0]["date"] == (today + timedelta(days=1)).isoformat()
    # hand: day i: 1 000 000 - 50 000 i, minus 400 000 from day 5. 600 000 - 50 000 i < 0 at i = 13
    assert f["points"][11]["balance"] == 0 and f["points"][12]["balance"] == -50_000
    assert f["first_below_zero"] == (today + timedelta(days=13)).isoformat()
    assert f["points"][4]["events"] == [{"description": "Servis", "amount": 400_000, "type": "expense"}]
    assert f["has_recurring_income"] is False and f["next_income"] is None
    assert f["past"][-1] == {"date": today.isoformat(), "balance": 1_000_000}


def test_forecast_next_income_and_days_bound(auth_client, db):
    _history_with_flexible_50k(auth_client, db)
    today = now_local().date()
    pay = today + timedelta(days=9)
    _item(db, type="income", amount=5_000_000, description="Gaji", frequency="weekly",
          weekday=pay.weekday(), next_run=pay)
    f = auth_client.get("/plan/forecast", params={"days": 30}).json()
    assert len(f["points"]) == 30
    assert f["has_recurring_income"] is True and f["next_income"] == pay.isoformat()
    assert auth_client.get("/plan/forecast", params={"days": 0}).status_code == 422
    assert auth_client.get("/plan/forecast", params={"days": 181}).status_code == 422


def test_forecast_without_history_has_no_flexible_spend(auth_client):
    f = auth_client.get("/plan/forecast", params={"days": 5}).json()
    assert f["flexible_per_day"] == 0 and f["periods_used"] == 0
    assert f["first_below_zero"] is None


def test_forecast_past_walks_back_and_skips_archived(auth_client):
    c = auth_client
    today = now_local().date()
    cash = _cash(c)
    c.post("/transactions", json={"amount": 200_000, "type": "income", "account_id": cash,
                                  "occurred_at": f"{(today - timedelta(days=2)).isoformat()}T12:00:00+07:00"})
    c.post("/transactions", json={"amount": 50_000, "type": "expense", "account_id": cash,
                                  "occurred_at": f"{(today - timedelta(days=1)).isoformat()}T12:00:00+07:00"})
    past = c.get("/plan/forecast", params={"days": 1}).json()["past"]
    by = {p["date"]: p["balance"] for p in past}
    assert by[today.isoformat()] == 150_000
    assert by[(today - timedelta(days=1)).isoformat()] == 150_000
    assert by[(today - timedelta(days=2)).isoformat()] == 200_000
    assert by[(today - timedelta(days=3)).isoformat()] == 0


# --- emergency fund ------------------------------------------------------------

def test_emergency_months_in_tenths_floor(auth_client, db):
    c = auth_client
    for n in (1, 2, 3):
        _tx(c, 1_000_000, _back(n))
    _tx(c, 5_000_000, _back(3), type="income")
    # balance = 5 000 000 - 3 000 000 = 2 000 000; usual expense 1 000 000 -> 2,0 months
    e = c.get("/plan/emergency").json()
    assert e == {"balance": 2_000_000, "usual_monthly_expense": 1_000_000,
                 "periods_used": 3, "months_tenths": 20}
    _tx(c, 300_000, _back(0))  # saldo 1 700 000 -> 17 tenths
    assert c.get("/plan/emergency").json()["months_tenths"] == 17
    _tx(c, 1_000_000, _back(0), type="income")  # 2 700 000 -> 27
    assert c.get("/plan/emergency").json()["months_tenths"] == 27


def test_emergency_floors_not_rounds(auth_client):
    c = auth_client
    for n in (1, 2, 3):
        _tx(c, 300_000, _back(n))
    _tx(c, 1_000_000, _back(3), type="income")  # balance 100 000; usual 300 000 -> 3.33
    assert c.get("/plan/emergency").json()["months_tenths"] == 3


def test_emergency_null_cases(auth_client):
    c = auth_client
    e = c.get("/plan/emergency").json()  # no history: usual expense 0
    assert e["months_tenths"] is None and e["periods_used"] == 0
    for n in (1, 2, 3):
        _tx(c, 100_000, _back(n))  # spending only: balance is negative
    e = c.get("/plan/emergency").json()
    assert e["balance"] < 0 and e["months_tenths"] is None


def test_new_endpoints_need_login(client):
    for path in ("/plan/forecast", "/plan/emergency", "/recurring/upcoming", "/goals/1/deposits"):
        assert client.get(path).status_code == 401
