from datetime import datetime, time

from sqlalchemy import select

from app.core.clock import LOCAL_TZ, now_local
from app.models import Account, Category, Transaction
from app.services.budget import overview
from app.services.period import current_period, prev_period


# ---------- Transfer antar akun ----------

def _accounts_by_name(auth_client):
    return {a["name"]: a for a in auth_client.get("/accounts").json()}


def test_transfer_moves_balance_and_reverses(auth_client):
    auth_client.post("/accounts", json={"name": "GoPay", "type": "ewallet", "balance": 100000})
    accs = _accounts_by_name(auth_client)
    cash, gopay = accs["Cash"]["id"], accs["GoPay"]["id"]

    resp = auth_client.post(
        "/transactions/transfer",
        json={"amount": 30000, "account_id": cash, "dest_account_id": gopay},
    )
    assert resp.status_code == 201, resp.text
    tx = resp.json()
    assert tx["type"] == "transfer" and tx["dest_account_id"] == gopay

    accs = _accounts_by_name(auth_client)
    assert float(accs["Cash"]["balance"]) == -30000
    assert float(accs["GoPay"]["balance"]) == 130000

    # transfer tidak masuk pengeluaran/pemasukan
    summary = auth_client.get("/analytics/summary").json()
    assert float(summary["total_expense"]) == 0
    assert float(summary["total_income"]) == 0

    # hapus transfer → saldo balik
    auth_client.delete(f"/transactions/{tx['id']}")
    accs = _accounts_by_name(auth_client)
    assert float(accs["Cash"]["balance"]) == 0
    assert float(accs["GoPay"]["balance"]) == 100000


def test_transfer_same_account_rejected(auth_client):
    cash = _accounts_by_name(auth_client)["Cash"]["id"]
    resp = auth_client.post(
        "/transactions/transfer",
        json={"amount": 1000, "account_id": cash, "dest_account_id": cash},
    )
    assert resp.status_code == 422


# ---------- Net worth ----------

def test_net_worth_sums_accounts_and_ignores_transfers(auth_client):
    auth_client.post("/accounts", json={"name": "Bank", "type": "bank", "balance": 500000})
    auth_client.post("/accounts", json={"name": "GoPay", "type": "ewallet", "balance": 150000})

    nw = auth_client.get("/accounts/net-worth").json()
    assert float(nw["total"]) == 650000  # Cash 0 + Bank 500k + GoPay 150k
    assert {a["name"] for a in nw["accounts"]} >= {"Cash", "Bank", "GoPay"}

    accs = _accounts_by_name(auth_client)
    # transfer antar akun → net worth tetap
    auth_client.post(
        "/transactions/transfer",
        json={"amount": 100000, "account_id": accs["Bank"]["id"], "dest_account_id": accs["GoPay"]["id"]},
    )
    assert float(auth_client.get("/accounts/net-worth").json()["total"]) == 650000

    # pengeluaran → net worth turun
    auth_client.post(
        "/transactions",
        json={"amount": 50000, "type": "expense", "account_id": accs["Cash"]["id"]},
    )
    assert float(auth_client.get("/accounts/net-worth").json()["total"]) == 600000


# ---------- Rollover budget ----------

def _spend_at(db, name, amount, occ, uid):
    cat = db.scalar(select(Category).where(Category.user_id == uid, Category.name == name))
    db.add(Transaction(
        user_id=uid, amount=amount, type="expense",
        category_id=cat.id, occurred_at=occ,
    ))
    db.commit()


def test_rollover_adds_prev_leftover(db, uid):
    makan = db.scalar(select(Category).where(Category.user_id == uid, Category.name == "Makan"))
    makan.monthly_budget = 100000
    makan.budget_rollover = True
    db.commit()

    prev = prev_period(current_period())
    py, pm = (int(x) for x in prev.split("-"))
    _spend_at(db, "Makan", 30000, datetime(py, pm, 15, 12, 0, tzinfo=LOCAL_TZ), uid)  # sisa 70k
    _spend_at(db, "Makan", 20000, now_local(), uid)

    cat = next(c for c in overview(db, uid).categories if c.name == "Makan")
    assert cat.budget == 170000  # 100k + 70k rollover
    assert cat.spent == 20000


def test_no_rollover_when_flag_off(db, uid):
    makan = db.scalar(select(Category).where(Category.user_id == uid, Category.name == "Makan"))
    makan.monthly_budget = 100000
    makan.budget_rollover = False
    db.commit()
    prev = prev_period(current_period())
    py, pm = (int(x) for x in prev.split("-"))
    _spend_at(db, "Makan", 30000, datetime(py, pm, 15, 12, 0, tzinfo=LOCAL_TZ), uid)

    cat = next(c for c in overview(db, uid).categories if c.name == "Makan")
    assert cat.budget == 100000


# ---------- Saving goals ----------

def test_goal_pct_rounds_down(auth_client):
    g = auth_client.post("/goals", json={"name": "Sepeda", "target_amount": 3}).json()
    g2 = auth_client.post(f"/goals/{g['id']}/contribute", json={"amount": 2}).json()
    assert g2["pct"] == 66 and g2["achieved"] is False  # 66.67% is not shown as 67


def test_goal_lifecycle(auth_client):
    g = auth_client.post("/goals", json={"name": "Laptop baru", "target_amount": 5000000}).json()
    assert g["pct"] == 0 and g["achieved"] is False

    g2 = auth_client.post(f"/goals/{g['id']}/contribute", json={"amount": 2000000}).json()
    assert float(g2["saved_amount"]) == 2000000 and g2["pct"] == 40

    g3 = auth_client.post(f"/goals/{g['id']}/contribute", json={"amount": 3000000}).json()
    assert g3["achieved"] is True and g3["pct"] == 100

    # tarik melebihi saldo → mentok 0
    g4 = auth_client.post(f"/goals/{g['id']}/contribute", json={"amount": -9999999999}).json()
    assert float(g4["saved_amount"]) == 0

    assert auth_client.delete(f"/goals/{g['id']}").status_code == 204
    assert auth_client.get("/goals").json() == []


def test_goal_contribution_moves_real_money(auth_client):
    auth_client.post("/accounts", json={"name": "Tabungan", "type": "bank", "balance": 0})
    accs = _accounts_by_name(auth_client)
    cash, tab = accs["Cash"]["id"], accs["Tabungan"]["id"]

    g = auth_client.post(
        "/goals",
        json={"name": "Liburan", "target_amount": 1000000, "account_id": tab},
    ).json()
    assert g["account_id"] == tab

    # nabung 300k dari Cash → Cash -300k, Tabungan +300k, progres 300k (30%)
    g2 = auth_client.post(
        f"/goals/{g['id']}/contribute",
        json={"amount": 300000, "from_account_id": cash},
    ).json()
    assert float(g2["saved_amount"]) == 300000 and g2["pct"] == 30
    accs = _accounts_by_name(auth_client)
    assert float(accs["Cash"]["balance"]) == -300000
    assert float(accs["Tabungan"]["balance"]) == 300000

    # tercatat sebagai transfer (bukan pengeluaran) di riwayat
    summary = auth_client.get("/analytics/summary").json()
    assert float(summary["total_expense"]) == 0
    txs = auth_client.get("/transactions", params={"type": "transfer"}).json()
    assert any(t["description"] == "Nabung: Liburan" for t in txs["items"])

    # tarik 100k → Tabungan -100k, Cash +100k, progres 200k
    g3 = auth_client.post(
        f"/goals/{g['id']}/contribute",
        json={"amount": -100000, "from_account_id": cash},
    ).json()
    assert float(g3["saved_amount"]) == 200000
    accs = _accounts_by_name(auth_client)
    assert float(accs["Cash"]["balance"]) == -200000
    assert float(accs["Tabungan"]["balance"]) == 200000


# ---------- Saldo dihitung dari transaksi (D-26) ----------

def _balance(auth_client, name):
    return _accounts_by_name(auth_client)[name]["balance"]


def test_balance_follows_create_edit_delete(auth_client):
    cash = _accounts_by_name(auth_client)["Cash"]["id"]
    tx = auth_client.post(
        "/transactions", json={"amount": 15000, "type": "expense", "account_id": cash}
    ).json()
    assert _balance(auth_client, "Cash") == -15000

    # edit the amount, then the type, then move it to another account
    auth_client.patch(f"/transactions/{tx['id']}", json={"amount": 20000})
    assert _balance(auth_client, "Cash") == -20000
    auth_client.patch(f"/transactions/{tx['id']}", json={"type": "income"})
    assert _balance(auth_client, "Cash") == 20000
    other = auth_client.post("/accounts", json={"name": "Bank", "type": "bank"}).json()["id"]
    auth_client.patch(f"/transactions/{tx['id']}", json={"account_id": other})
    assert _balance(auth_client, "Cash") == 0
    assert _balance(auth_client, "Bank") == 20000

    auth_client.delete(f"/transactions/{tx['id']}")
    assert _balance(auth_client, "Bank") == 0


def test_create_account_balance_is_the_opening_balance(auth_client):
    acc = auth_client.post("/accounts", json={"name": "Bank", "type": "bank", "balance": 100000}).json()
    assert acc["balance"] == 100000
    auth_client.post("/transactions", json={"amount": 30000, "type": "expense", "account_id": acc["id"]})
    assert _balance(auth_client, "Bank") == 70000


def test_editing_balance_rebaselines_so_result_equals_typed_number(auth_client):
    acc = auth_client.post("/accounts", json={"name": "Bank", "type": "bank", "balance": 100000}).json()
    auth_client.post("/transactions", json={"amount": 30000, "type": "expense", "account_id": acc["id"]})
    resp = auth_client.patch(f"/accounts/{acc['id']}", json={"balance": 200000})
    assert resp.json()["balance"] == 200000          # the typed number, in the response
    assert _balance(auth_client, "Bank") == 200000   # and on the next read
    # later transactions still move it from the new baseline
    auth_client.post("/transactions", json={"amount": 5000, "type": "income", "account_id": acc["id"]})
    assert _balance(auth_client, "Bank") == 205000
    # a rename alone leaves the balance alone
    auth_client.patch(f"/accounts/{acc['id']}", json={"name": "BCA"})
    assert _balance(auth_client, "BCA") == 205000


def test_net_worth_is_sum_of_computed_balances(auth_client):
    auth_client.post("/accounts", json={"name": "Bank", "type": "bank", "balance": 500000})
    cash = _accounts_by_name(auth_client)["Cash"]["id"]
    auth_client.post("/transactions", json={"amount": 50000, "type": "income", "account_id": cash})
    assert auth_client.get("/accounts/net-worth").json()["total"] == 550000


def test_deleted_account_transactions_stop_counting(auth_client, db):
    bank = auth_client.post("/accounts", json={"name": "Bank", "type": "bank", "balance": 100000}).json()["id"]
    cash = _accounts_by_name(auth_client)["Cash"]["id"]
    auth_client.post("/transactions/transfer", json={"amount": 40000, "account_id": cash, "dest_account_id": bank})
    assert _balance(auth_client, "Cash") == -40000
    # The API refuses to delete an account that has rows (M17, 409), so the database rule
    # (ON DELETE SET NULL) is exercised directly.
    assert auth_client.delete(f"/accounts/{bank}").status_code == 409
    from app.models import Account

    db.delete(db.get(Account, bank))
    db.commit()
    # the transfer's dest was nulled by the database; Cash still shows its own outflow
    assert _balance(auth_client, "Cash") == -40000
    assert auth_client.get("/accounts/net-worth").json()["total"] == -40000


def test_reconcile_endpoint_is_gone(auth_client):
    assert auth_client.post("/accounts/reconcile").status_code in (404, 405, 422)


def test_goal_linked_to_account_shows_its_balance(auth_client):
    tab = auth_client.post("/accounts", json={"name": "Tabungan", "type": "bank", "balance": 250000}).json()["id"]
    g = auth_client.post(
        "/goals", json={"name": "Liburan", "target_amount": 1000000, "account_id": tab}
    ).json()
    assert g["saved_amount"] == 250000 and g["pct"] == 25 and g["achieved"] is False
    # a transaction on the account moves the goal without touching the goal
    auth_client.post("/transactions", json={"amount": 750000, "type": "income", "account_id": tab})
    g = auth_client.get("/goals").json()[0]
    assert g["saved_amount"] == 1000000 and g["pct"] == 100 and g["achieved"] is True


def test_contribute_to_linked_goal_needs_source_account(auth_client):
    cash = _accounts_by_name(auth_client)["Cash"]["id"]
    tab = auth_client.post("/accounts", json={"name": "Tabungan", "type": "bank"}).json()["id"]
    g = auth_client.post("/goals", json={"name": "Motor", "target_amount": 500000, "account_id": tab}).json()
    resp = auth_client.post(f"/goals/{g['id']}/contribute", json={"amount": 1000})
    assert resp.status_code == 422 and "akun sumber" in resp.json()["detail"]
    ok = auth_client.post(
        f"/goals/{g['id']}/contribute", json={"amount": 100000, "from_account_id": cash}
    ).json()
    assert ok["saved_amount"] == 100000
    assert _balance(auth_client, "Tabungan") == 100000 and _balance(auth_client, "Cash") == -100000


def test_goal_contribution_without_savings_account_rejected(auth_client):
    cash = _accounts_by_name(auth_client)["Cash"]["id"]
    g = auth_client.post(
        "/goals", json={"name": "Tanpa akun", "target_amount": 500000}
    ).json()
    assert g["account_id"] is None
    # kirim akun sumber padahal target tak punya akun tabungan → 422
    resp = auth_client.post(
        f"/goals/{g['id']}/contribute",
        json={"amount": 1000, "from_account_id": cash},
    )
    assert resp.status_code == 422
    # tanpa akun sumber tetap boleh (mode counter)
    g2 = auth_client.post(
        f"/goals/{g['id']}/contribute", json={"amount": 1000}
    ).json()
    assert float(g2["saved_amount"]) == 1000
