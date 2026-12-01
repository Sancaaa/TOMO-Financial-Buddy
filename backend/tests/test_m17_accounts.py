"""M17 (Akun): archive, balance adjustment, the per-account overview and the pattern."""

from sqlalchemy import select

from app.bot.dispatcher import handle_update
from app.core.clock import now_local
from app.models import Transaction, User

MARCH = "2026-03"  # a past period: 31 days, so the burn maths has fixed numbers
CHAT = 778
LOCKED = "Penyesuaian saldo tidak bisa diubah. Hapus lalu sesuaikan lagi ya."


# --- helpers -----------------------------------------------------------------

def _cat(c, name):
    return next(x for x in c.get("/categories").json() if x["name"] == name)["id"]


def _acc(c, name="Cash"):
    return next(a for a in c.get("/accounts").json() if a["name"] == name)["id"]


def _new(c, name, balance=0):
    r = c.post("/accounts", json={"name": name, "type": "bank", "balance": balance})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _tx(c, amount, type="expense", at="2026-03-10T12:00:00+07:00", **kw):
    r = c.post("/transactions", json={"amount": amount, "type": type, "occurred_at": at, **kw})
    assert r.status_code == 201, r.text
    return r.json()


def _balance(c, account_id):
    return next(a for a in c.get("/accounts", params={"include_archived": True}).json()
                if a["id"] == account_id)["balance"]


def _overview(c, month=MARCH):
    r = c.get("/accounts/overview", params={"month": month})
    assert r.status_code == 200, r.text
    return r.json()


def _card(ov, account_id):
    return next(a for a in ov["accounts"] if a["id"] == account_id)


# --- overview: the sums ------------------------------------------------------

def test_account_expenses_plus_unassigned_equal_the_period_total(auth_client):
    a, b, cash = _new(auth_client, "A"), _new(auth_client, "B"), _acc(auth_client)
    _tx(auth_client, 62_000, account_id=a)
    _tx(auth_client, 30_000, account_id=b)
    _tx(auth_client, 8_000, account_id=cash)
    _tx(auth_client, 5_000)  # no account at all
    _tx(auth_client, 7_000, "income", account_id=a)
    _tx(auth_client, 3_000, "income")

    ov = _overview(auth_client)
    assert ov["total_out"] == 105_000
    assert sum(c["expense"] for c in ov["accounts"]) + ov["unassigned"]["expense"] == ov["total_out"]
    assert sum(c["income"] for c in ov["accounts"]) + ov["unassigned"]["income"] == ov["total_in"]
    assert ov["unassigned"] == {"income": 3_000, "expense": 5_000}
    assert ov["total_in"] == 10_000 and ov["net"] == 10_000 - 105_000
    # the period total is what analytics says too
    summary = auth_client.get("/analytics/summary", params={"month": MARCH}).json()
    assert summary["total_expense"] == ov["total_out"]
    # cards: most spending first
    assert [c["id"] for c in ov["accounts"]] == [a, b, cash]
    assert _card(ov, a)["net"] == 7_000 - 62_000
    # share is the one percentage helper, rounded down: 30000 / 105000 = 28.57
    assert _card(ov, b)["share_pct"] == 28
    assert _card(ov, a)["share_pct"] == 59  # 59.04
    assert (ov["month"], ov["label"], ov["start"], ov["end"]) == (
        MARCH, "Maret 2026", "2026-03-01", "2026-03-31"
    )


def test_no_unassigned_is_null(auth_client):
    _tx(auth_client, 5_000, account_id=_acc(auth_client))
    assert _overview(auth_client)["unassigned"] is None


def test_transfers_and_adjustments_are_neither_income_nor_expense(auth_client):
    a, b = _new(auth_client, "A", 100_000), _new(auth_client, "B")
    _tx(auth_client, 10_000, account_id=a)
    before = _overview(auth_client)
    _tx(auth_client, 20_000, "transfer", account_id=a, dest_account_id=b)
    r = auth_client.post(
        f"/accounts/{a}/adjust", json={"balance": 1_000, "occurred_at": "2026-03-12T12:00:00+07:00"}
    )
    assert r.status_code == 201, r.text

    after = _overview(auth_client)
    for key in ("total_in", "total_out", "net"):
        assert after[key] == before[key]
    for acc in (a, b):
        assert (_card(after, acc)["income"], _card(after, acc)["expense"]) == (
            _card(before, acc)["income"], _card(before, acc)["expense"]
        )
    # but the saldo moved: A = 100000 - 10000 - 20000, then adjusted to 1000
    assert _card(after, a)["balance"] == 1_000
    assert _card(after, a)["saldo"][-1] == 1_000
    assert _card(after, b)["balance"] == 20_000


def test_burn_net_burn_and_days_left_hand_example(auth_client):
    a = _new(auth_client, "A", 100_000)  # balance after the rows below: 48000
    _tx(auth_client, 62_000, account_id=a)
    _tx(auth_client, 10_000, "income", account_id=a)
    ov = _overview(auth_client)
    assert ov["days_elapsed"] == 31  # a past period counts its whole cycle
    c = _card(ov, a)
    assert c["balance"] == 48_000
    assert c["burn_per_day"] == 62_000 // 31 == 2_000
    assert c["net_burn_per_day"] == 52_000 // 31 == 1_677
    assert c["days_left"] == 48_000 // 1_677 == 28


def test_days_left_is_null_when_income_covers_spending_or_balance_is_gone(auth_client):
    earning = _new(auth_client, "Gaji", 50_000)
    _tx(auth_client, 10_000, account_id=earning)
    _tx(auth_client, 40_000, "income", account_id=earning)
    overdrawn = _new(auth_client, "Minus", -5_000)
    _tx(auth_client, 31_000, account_id=overdrawn)
    idle = _new(auth_client, "Diam", 10_000)

    ov = _overview(auth_client)
    c = _card(ov, earning)
    assert c["net_burn_per_day"] == 0 and c["days_left"] is None  # income > expense
    c = _card(ov, overdrawn)
    assert c["net_burn_per_day"] == 1_000 and c["balance"] == -36_000
    assert c["days_left"] is None  # no saldo left to run out
    c = _card(ov, idle)
    assert (c["burn_per_day"], c["net_burn_per_day"], c["days_left"]) == (0, 0, None)


def test_current_period_burn_counts_days_so_far_and_saldo_ends_at_the_balance(auth_client):
    a = _new(auth_client, "A", 500_000)
    _tx(auth_client, 40_000, account_id=a, at=now_local().isoformat())
    ov = auth_client.get("/accounts/overview").json()
    today = now_local().date()
    assert ov["month"] == f"{today.year:04d}-{today.month:02d}"
    assert ov["days_elapsed"] == today.day
    c = _card(ov, a)
    assert c["burn_per_day"] == 40_000 // today.day
    assert len(c["saldo"]) == today.day
    assert c["saldo"][-1] == c["balance"] == 460_000
    assert c["saldo"][0] in (500_000, 460_000)  # the 460000 only if today is the first day


def test_saldo_line_has_one_end_of_day_value_per_day(auth_client):
    a = _new(auth_client, "A", 100_000)
    _tx(auth_client, 10_000, account_id=a, at="2026-02-20T12:00:00+07:00")  # before the period
    _tx(auth_client, 5_000, account_id=a, at="2026-03-02T09:00:00+07:00")
    _tx(auth_client, 1_000, "income", account_id=a, at="2026-03-02T20:00:00+07:00")
    line = _card(_overview(auth_client), a)["saldo"]
    assert len(line) == 31
    assert line[0] == 90_000  # 1 March: nothing happened yet
    assert line[1] == 86_000  # 2 March: -5000 +1000
    assert line[-1] == 86_000


def test_trend_is_six_periods_ending_with_this_one(auth_client):
    a = _new(auth_client, "A")
    _tx(auth_client, 11_000, account_id=a, at="2026-01-15T12:00:00+07:00")
    _tx(auth_client, 22_000, account_id=a)
    _tx(auth_client, 4_000, "income", account_id=a, at="2025-12-05T12:00:00+07:00")
    ov = _overview(auth_client)
    trend = _card(ov, a)["trend"]
    assert [t["month"] for t in trend] == [
        "2025-10", "2025-11", "2025-12", "2026-01", "2026-02", "2026-03"
    ]
    assert [t["expense"] for t in trend] == [0, 0, 0, 11_000, 0, 22_000]
    assert trend[-1]["label"] == "Maret 2026"
    assert ov["periods_with_data"] == 3  # Dec (income), Jan and Mar


def test_archived_account_is_listed_only_with_activity_in_the_period(auth_client):
    quiet, busy = _new(auth_client, "Sepi"), _new(auth_client, "Ramai")
    _tx(auth_client, 9_000, account_id=busy)
    for acc in (quiet, busy):
        assert auth_client.patch(f"/accounts/{acc}", json={"archived": True}).status_code == 200
    ov = _overview(auth_client)
    ids = [c["id"] for c in ov["accounts"]]
    assert busy in ids and quiet not in ids
    assert _card(ov, busy)["archived"] is True
    # another period where "Ramai" did nothing: gone again
    assert busy not in [c["id"] for c in _overview(auth_client, "2026-04")["accounts"]]
    # the archived account's money is still in the total balance
    assert _overview(auth_client)["total_balance"] == -9_000


def test_overview_never_shows_another_users_data(auth_client, make_client):
    auth_client.post("/admin/users", json={"username": "bob", "password": "bobpass123"})
    bob = make_client("bob", "bobpass123")
    bob_acc = _acc(bob)
    _tx(bob, 77_000, account_id=bob_acc)
    _tx(auth_client, 1_000, account_id=_acc(auth_client))

    ov = _overview(auth_client)
    assert ov["total_out"] == 1_000
    assert bob_acc not in [c["id"] for c in ov["accounts"]] or all(
        c["expense"] <= 1_000 for c in ov["accounts"]
    )
    assert len(ov["accounts"]) == 1
    assert _overview(bob)["total_out"] == 77_000
    assert auth_client.get("/accounts/overview", params={"month": "bad"}).status_code == 422


# --- pattern -----------------------------------------------------------------

def _pattern(c, account_id, **params):
    r = c.get(f"/accounts/{account_id}/pattern", params={"month": MARCH, **params})
    assert r.status_code == 200, r.text
    return r.json()


def test_pattern_weekday_and_cycle_day_add_up_to_the_expense(auth_client):
    a = _new(auth_client, "A")
    _tx(auth_client, 10_000, account_id=a, at="2026-03-02T12:00:00+07:00")  # Monday
    _tx(auth_client, 5_000, account_id=a, at="2026-03-02T18:00:00+07:00")  # Monday
    _tx(auth_client, 7_000, account_id=a, at="2026-03-08T12:00:00+07:00")  # Sunday
    _tx(auth_client, 3_000, account_id=a, at="2026-03-31T23:30:00+07:00")  # last day
    _tx(auth_client, 99_000, account_id=_acc(auth_client))  # another account
    _tx(auth_client, 9_000, "income", account_id=a)

    p = _pattern(auth_client, a)
    assert p["weekday"][0] == 15_000 and p["weekday"][6] == 7_000
    assert sum(p["weekday"]) == 25_000 == sum(p["cycle_day"])
    assert len(p["weekday"]) == 7 and len(p["cycle_day"]) == 31
    assert p["cycle_day"][1] == 15_000 and p["cycle_day"][7] == 7_000 and p["cycle_day"][30] == 3_000
    # 31 March 2026 is a Tuesday
    assert p["weekday"][1] == 3_000
    assert (p["month"], p["start"], p["end"]) == (MARCH, "2026-03-01", "2026-03-31")
    # weeks are 7-day blocks from the start: 5 blocks for 31 days
    assert [w["start"] for w in p["weeks"]] == [
        "2026-03-01", "2026-03-08", "2026-03-15", "2026-03-22", "2026-03-29"
    ]
    assert [w["expense"] for w in p["weeks"]] == [15_000, 7_000, 0, 0, 3_000]
    assert p["weeks"][1]["income"] == 9_000  # 10 March is in the second block
    assert p["account"]["id"] == a and p["account"]["archived"] is False
    assert len(p["trend"]) == 6 and p["trend"][-1]["expense"] == 25_000
    assert len(p["saldo"]) == 31


def test_pattern_small_expenses_with_a_custom_threshold(auth_client):
    a = _new(auth_client, "A")
    for amount in (10_000, 25_000, 30_000, 100_000):
        _tx(auth_client, amount, account_id=a)
    p = _pattern(auth_client, a)  # default threshold 25000: up to and including it
    assert p["small"] == {
        "threshold": 25_000, "count": 2, "expense": 35_000,
        "share_pct": 35_000 * 100 // 165_000, "total_count": 4,
    }
    p = _pattern(auth_client, a, small=10_000)
    assert (p["small"]["count"], p["small"]["expense"], p["small"]["share_pct"]) == (1, 10_000, 6)
    assert auth_client.get(f"/accounts/{a}/pattern", params={"small": 0}).status_code == 422


def test_pattern_top_five_categories_and_the_rest(auth_client):
    a = _new(auth_client, "A")
    cats = auth_client.get("/categories", params={"type": "expense"}).json()
    assert len(cats) >= 7
    for i, cat in enumerate(cats[:6]):  # six categories: 60k, 50k, ... 10k
        _tx(auth_client, (6 - i) * 10_000, account_id=a, category_id=cat["id"])
    _tx(auth_client, 5_000, account_id=a)  # uncategorised, the smallest
    p = _pattern(auth_client, a)
    total = 215_000
    assert [c["expense"] for c in p["top_categories"]] == [60_000, 50_000, 40_000, 30_000, 20_000]
    assert p["top_categories"][0]["category_id"] == cats[0]["id"]
    assert p["top_categories"][0]["share_pct"] == 60_000 * 100 // total
    assert p["other_categories"] == {"count": 2, "expense": 15_000}  # 10k and the 5k
    # with few categories an uncategorised row (e.g. after its category is deleted) shows up by name
    b = _new(auth_client, "B")
    temp = auth_client.post("/categories", json={"name": "Sementara", "type": "expense"}).json()["id"]
    _tx(auth_client, 5_000, account_id=b, category_id=temp)
    assert auth_client.delete(f"/categories/{temp}").status_code == 204
    top = _pattern(auth_client, b)["top_categories"]
    assert top == [{"category_id": None, "name": "Tanpa kategori", "expense": 5_000, "share_pct": 100}]
    assert _pattern(auth_client, b)["other_categories"] == {"count": 0, "expense": 0}


def test_pattern_of_a_foreign_or_missing_account_is_404(auth_client, make_client):
    auth_client.post("/admin/users", json={"username": "bob", "password": "bobpass123"})
    bob = make_client("bob", "bobpass123")
    r = auth_client.get(f"/accounts/{_acc(bob)}/pattern")
    assert r.status_code == 404 and r.json()["detail"] == "Akun tidak ditemukan"
    assert auth_client.get("/accounts/99999/pattern").status_code == 404


def test_pattern_works_for_an_archived_account(auth_client):
    a = _new(auth_client, "A")
    auth_client.patch(f"/accounts/{a}", json={"archived": True})
    assert _pattern(auth_client, a)["account"]["archived"] is True


def test_past_period_balance_excludes_later_transactions(auth_client):
    a = _new(auth_client, "Tabungan", 100_000)
    _tx(auth_client, 50_000, "income", account_id=a, at="2026-03-15T12:00:00+07:00")
    _tx(auth_client, 20_000, "expense", account_id=a, at="2026-03-20T12:00:00+07:00")
    _tx(auth_client, 40_000, "expense", account_id=a, at="2026-04-05T12:00:00+07:00")

    # February (before any transaction): only opening balance, March/April excluded
    feb = _pattern(auth_client, a, month="2026-02")
    assert feb["period_balance"] == 100_000
    assert feb["account"]["balance"] == 90_000  # live balance still includes all rows
    assert (feb["income"], feb["expense"]) == (0, 0)

    # March: includes March rows (+50k -20k = 130k), excludes April (-40k)
    mar = _pattern(auth_client, a, month="2026-03")
    assert mar["period_balance"] == 130_000
    assert (mar["income"], mar["expense"]) == (50_000, 20_000)

    # Overview for past periods respects the same cutoff
    ov_feb = _overview(auth_client, "2026-02")
    assert _card(ov_feb, a)["balance"] == 100_000
    ov_mar = _overview(auth_client, "2026-03")
    assert _card(ov_mar, a)["balance"] == 130_000


def test_can_delete_and_neutral_shares_and_trend_income(auth_client):
    used = _new(auth_client, "Dipakai", 100_000)
    empty = _new(auth_client, "Kosong", 300_000)
    minus = _new(auth_client, "Minus", -50_000)
    _tx(auth_client, 200_000, "income", account_id=used)
    _tx(auth_client, 50_000, "expense", account_id=used)

    ov = _overview(auth_client)
    # used balance = 250k, empty = 300k, minus = -50k -> positive total = 550k
    assert ov["positive_balance_total"] == 550_000
    assert _card(ov, used)["can_delete"] is False
    assert _card(ov, empty)["can_delete"] is True
    assert _card(ov, minus)["can_delete"] is True
    assert _card(ov, used)["income_share_pct"] == 100
    assert _card(ov, used)["balance_share_pct"] == 250_000 * 100 // 550_000
    assert _card(ov, minus)["balance_share_pct"] == 0
    assert _card(ov, used)["trend"][-1]["income"] == 200_000
    assert _pattern(auth_client, used)["can_delete"] is False
    assert _pattern(auth_client, empty)["can_delete"] is True
    assert _pattern(auth_client, used)["trend"][-1]["income"] == 200_000


# --- archive -----------------------------------------------------------------

def test_archived_account_leaves_the_list_but_stays_in_net_worth(auth_client):
    a = _new(auth_client, "Lama", 70_000)
    r = auth_client.patch(f"/accounts/{a}", json={"archived": True})
    assert r.status_code == 200 and r.json()["archived"] is True

    assert a not in [x["id"] for x in auth_client.get("/accounts").json()]
    everything = auth_client.get("/accounts", params={"include_archived": True}).json()
    assert everything[-1]["id"] == a and everything[-1]["archived"] is True  # archived last
    nw = auth_client.get("/accounts/net-worth").json()
    assert nw["total"] == 70_000
    assert next(x for x in nw["accounts"] if x["id"] == a)["archived"] is True

    r = auth_client.patch(f"/accounts/{a}", json={"archived": False})
    assert r.json()["archived"] is False
    assert a in [x["id"] for x in auth_client.get("/accounts").json()]


def test_default_account_skips_an_archived_one(auth_client, db):
    cash, gopay = _acc(auth_client), _new(auth_client, "GoPay")
    assert auth_client.put("/accounts/default", json={"account_id": gopay}).status_code == 204
    auth_client.patch(f"/accounts/{gopay}", json={"archived": True})

    assert auth_client.get("/auth/me").json()["default_account_id"] == cash
    saved = auth_client.post("/transactions/quick", json={"text": "makan 15k"}).json()
    assert saved["account_id"] == cash

    user = db.scalar(select(User))
    user.telegram_chat_id = str(CHAT)
    db.commit()

    class TG:
        def send_message(self, *a, **k):
            return {"ok": True}

    handle_update({"message": {"chat": {"id": CHAT}, "text": "kopi 10k", "message_id": 1}}, db, TG())
    assert db.scalars(select(Transaction).where(Transaction.source == "telegram")).one().account_id == cash


def test_first_account_fallback_skips_archived_too(auth_client):
    cash, other = _acc(auth_client), _new(auth_client, "Lain")
    auth_client.patch(f"/accounts/{cash}", json={"archived": True})
    assert auth_client.get("/auth/me").json()["default_account_id"] == other
    auth_client.patch(f"/accounts/{other}", json={"archived": True})
    assert auth_client.get("/auth/me").json()["default_account_id"] is None


def test_setting_an_archived_account_as_default_is_422(auth_client):
    a = _new(auth_client, "Lama")
    auth_client.patch(f"/accounts/{a}", json={"archived": True})
    r = auth_client.put("/accounts/default", json={"account_id": a})
    assert r.status_code == 422 and r.json()["detail"] == "Akun ini sudah diarsipkan"


def test_new_rows_on_an_archived_account_are_not_blocked(auth_client):
    a = _new(auth_client, "Lama")
    auth_client.patch(f"/accounts/{a}", json={"archived": True})
    _tx(auth_client, 1_000, account_id=a)  # undo of a bulk delete must still work
    assert _balance(auth_client, a) == -1_000


def test_delete_only_an_account_without_rows(auth_client):
    used, dest_only, empty = _new(auth_client, "Dipakai"), _new(auth_client, "Tujuan"), _new(auth_client, "Kosong")
    _tx(auth_client, 1_000, account_id=used)
    _tx(auth_client, 500, "transfer", account_id=used, dest_account_id=dest_only)

    for acc in (used, dest_only):  # either side counts
        r = auth_client.delete(f"/accounts/{acc}")
        assert r.status_code == 409
        assert r.json()["detail"] == "Akun ini masih punya transaksi. Arsipkan saja ya."
    assert auth_client.delete(f"/accounts/{empty}").status_code == 204
    assert auth_client.delete(f"/accounts/{empty}").status_code == 404


# --- adjustment --------------------------------------------------------------

def test_adjust_up_and_down_changes_the_balance_exactly(auth_client):
    a = _new(auth_client, "A", 100_000)
    up = auth_client.post(f"/accounts/{a}/adjust", json={"balance": 130_000, "note": "uang di laci"})
    assert up.status_code == 201, up.text
    body = up.json()
    assert body["account"]["balance"] == 130_000
    tx = body["transaction"]
    assert (tx["type"], tx["source"], tx["amount"]) == ("transfer", "adjustment", 30_000)
    assert (tx["account_id"], tx["dest_account_id"]) == (None, a)
    assert (tx["description"], tx["note"]) == ("Penyesuaian saldo", "uang di laci")

    down = auth_client.post(f"/accounts/{a}/adjust", json={"balance": 90_000}).json()
    assert down["account"]["balance"] == 90_000 == _balance(auth_client, a)
    assert (down["transaction"]["amount"], down["transaction"]["account_id"],
            down["transaction"]["dest_account_id"]) == (40_000, a, None)
    # a negative target works too
    assert auth_client.post(f"/accounts/{a}/adjust", json={"balance": -5}).json()["account"]["balance"] == -5


def test_adjust_to_the_same_balance_is_422(auth_client):
    a = _new(auth_client, "A", 100_000)
    r = auth_client.post(f"/accounts/{a}/adjust", json={"balance": 100_000})
    assert r.status_code == 422
    assert r.json()["detail"] == "Saldo sudah sama, tidak ada yang disesuaikan"
    assert auth_client.get("/transactions").json()["total"] == 0


def test_adjust_foreign_account_is_404_and_bad_body_is_422(auth_client, make_client):
    auth_client.post("/admin/users", json={"username": "bob", "password": "bobpass123"})
    bob = make_client("bob", "bobpass123")
    assert auth_client.post(f"/accounts/{_acc(bob)}/adjust", json={"balance": 5}).status_code == 404
    a = _acc(auth_client)
    assert auth_client.post(f"/accounts/{a}/adjust", json={"balance": 1.5}).status_code == 422
    assert auth_client.post(f"/accounts/{a}/adjust", json={"balance": 5, "note": "x" * 2001}).status_code == 422
    # a difference above the per-amount cap cannot be one row
    big = _new(auth_client, "Besar", -10**15)
    assert auth_client.post(f"/accounts/{big}/adjust", json={"balance": 10**15}).status_code == 422


def test_adjustment_is_not_income_or_expense_anywhere(auth_client):
    a = _new(auth_client, "A", 100_000)
    makan = _cat(auth_client, "Makan")
    auth_client.put("/budgets", json={"category_id": makan, "amount": 100_000})
    now = now_local().isoformat()
    _tx(auth_client, 20_000, account_id=a, category_id=makan, at=now)

    def snapshot():
        return (
            auth_client.get("/analytics/summary").json(),
            auth_client.get("/analytics/trend").json(),
            auth_client.get("/analytics/heatmap").json(),
            auth_client.get("/budgets").json(),
            auth_client.get("/budgets/safe-to-spend").json(),
            {k: v for k, v in auth_client.get("/transactions").json().items() if k.startswith("total_") or k == "net"},
            auth_client.get("/accounts/overview").json()["total_out"],
        )

    before = snapshot()
    auth_client.post(f"/accounts/{a}/adjust", json={"balance": 500_000})
    auth_client.post(f"/accounts/{a}/adjust", json={"balance": 10_000})
    after = snapshot()

    summary_before, summary_after = before[0], after[0]
    assert summary_after["count"] == summary_before["count"] + 2  # the rows exist...
    summary_before["count"] = summary_after["count"]
    assert after == (summary_before, *before[1:])  # ...but no sum moved
    assert after[5] == {"total_in": 0, "total_out": 20_000, "net": -20_000}
    # and Riwayat can list or exclude them by source
    rows = auth_client.get("/transactions", params={"source": "adjustment"}).json()
    assert rows["total"] == 2 and rows["total_in"] == 0 and rows["total_out"] == 0


def test_patch_balance_creates_an_adjustment_row_not_a_new_opening_balance(auth_client, db):
    a = _new(auth_client, "A", 100_000)
    _tx(auth_client, 10_000, account_id=a)
    r = auth_client.patch(f"/accounts/{a}", json={"balance": 250_000, "name": "A2"})
    assert r.status_code == 200
    assert (r.json()["balance"], r.json()["name"]) == (250_000, "A2")

    rows = auth_client.get("/transactions", params={"source": "adjustment"}).json()["items"]
    assert [(t["amount"], t["dest_account_id"]) for t in rows] == [(160_000, a)]
    from app.models import Account

    db.expire_all()
    assert db.get(Account, a).opening_balance == 100_000  # unchanged

    # the same balance again is a no-op, so a rename that carries it along still works
    r = auth_client.patch(f"/accounts/{a}", json={"balance": 250_000, "name": "A3"})
    assert r.status_code == 200 and r.json()["name"] == "A3"
    assert auth_client.get("/transactions", params={"source": "adjustment"}).json()["total"] == 1


def test_creating_an_account_with_a_balance_is_not_an_adjustment(auth_client):
    _new(auth_client, "Baru", 80_000)
    assert auth_client.get("/transactions").json()["total"] == 0


def test_adjustment_rows_cannot_be_edited(auth_client):
    a, b = _new(auth_client, "A", 1_000), _new(auth_client, "B")
    adj = auth_client.post(f"/accounts/{a}/adjust", json={"balance": 5_000}).json()["transaction"]
    normal = _tx(auth_client, 2_000, account_id=a)

    for body in ({"amount": 9}, {"note": "x"}, {"category_id": None}):
        r = auth_client.patch(f"/transactions/{adj['id']}", json=body)
        assert r.status_code == 422 and r.json()["detail"] == LOCKED

    for body in (
        {"action": "set_category", "category_id": _cat(auth_client, "Makan")},
        {"action": "set_account", "account_id": b},
    ):  # all or nothing: the normal row in the same selection is untouched too
        r = auth_client.post("/transactions/bulk", json={"ids": [normal["id"], adj["id"]], **body})
        assert r.status_code == 422 and r.json()["detail"] == LOCKED
    unchanged = auth_client.get(f"/transactions/{normal['id']}").json()
    assert unchanged["account_id"] == a and unchanged["category_id"] == normal["category_id"]


def test_deleting_an_adjustment_restores_the_old_balance_and_keeps_a_revision(auth_client, db):
    from app.models import TransactionRevision

    a = _new(auth_client, "A", 100_000)
    adj = auth_client.post(f"/accounts/{a}/adjust", json={"balance": 60_000}).json()["transaction"]
    assert _balance(auth_client, a) == 60_000
    assert auth_client.delete(f"/transactions/{adj['id']}").status_code == 204
    assert _balance(auth_client, a) == 100_000
    db.expire_all()
    assert db.scalars(select(TransactionRevision)).one().action == "delete"

    # bulk delete works too
    adj = auth_client.post(f"/accounts/{a}/adjust", json={"balance": 1}).json()["transaction"]
    r = auth_client.post("/transactions/bulk", json={"ids": [adj["id"]], "action": "delete"})
    assert r.status_code == 200 and r.json()["count"] == 1
    assert _balance(auth_client, a) == 100_000


def test_undo_of_a_bulk_delete_can_post_an_adjustment_back(auth_client):
    a = _new(auth_client, "A", 100_000)
    adj = auth_client.post(f"/accounts/{a}/adjust", json={"balance": 60_000}).json()["transaction"]
    auth_client.delete(f"/transactions/{adj['id']}")
    r = auth_client.post("/transactions/batch", json={"items": [{
        "amount": adj["amount"], "type": "transfer", "source": "adjustment",
        "account_id": adj["account_id"], "dest_account_id": adj["dest_account_id"],
        "description": adj["description"], "occurred_at": adj["occurred_at"],
    }]})
    assert r.status_code == 201, r.text
    assert _balance(auth_client, a) == 60_000


def test_a_fake_adjustment_must_be_a_one_sided_transfer(auth_client):
    a, b = _new(auth_client, "A"), _new(auth_client, "B")
    bad = [
        {"type": "expense", "account_id": a},
        {"type": "income", "dest_account_id": a},
        {"type": "transfer", "account_id": a, "dest_account_id": b},
        {"type": "transfer"},
    ]
    for body in bad:
        for url, payload in (
            ("/transactions", {"amount": 5, "source": "adjustment", **body}),
            ("/transactions/batch", {"items": [{"amount": 5, "source": "adjustment", **body}]}),
        ):
            r = auth_client.post(url, json=payload)
            assert r.status_code == 422, (url, body)
            assert r.json()["detail"] == "Penyesuaian saldo harus berupa transfer dengan satu akun saja"
    assert auth_client.get("/transactions").json()["total"] == 0
