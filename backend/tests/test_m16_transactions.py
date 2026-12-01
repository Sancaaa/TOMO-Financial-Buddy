"""M16 (Catat and Riwayat): default account, list filters and totals, bulk change,
Catat banyak, the revisions view and the filtered export."""

import pytest
from sqlalchemy import func, select

from app.bot.dispatcher import handle_update
from app.models import KeywordRule, Transaction, TransactionRevision, User

CHAT = 777


# --- helpers -----------------------------------------------------------------

def _cat(c, name):
    return next(x for x in c.get("/categories").json() if x["name"] == name)["id"]


def _acc(c, name="Cash"):
    return next(a for a in c.get("/accounts").json() if a["name"] == name)["id"]


def _new_account(c, name):
    r = c.post("/accounts", json={"name": name, "type": "ewallet"})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _tx(c, amount, type="expense", at="2026-03-10T12:00:00+07:00", **kw):
    r = c.post("/transactions", json={"amount": amount, "type": type, "occurred_at": at, **kw})
    assert r.status_code == 201, r.text
    return r.json()


def _revisions(db):
    db.expire_all()
    return list(db.scalars(select(TransactionRevision).order_by(TransactionRevision.id)))


def _ids(resp):
    assert resp.status_code == 200, resp.text
    return [t["id"] for t in resp.json()["items"]]


class FakeTG:
    def __init__(self):
        self.sent = []

    def send_message(self, chat_id, text, reply_markup=None):
        self.sent.append((chat_id, text, reply_markup))
        return {"ok": True}


# --- default account ---------------------------------------------------------

def test_default_account_is_used_by_quick_add_and_preview(auth_client):
    cash = _acc(auth_client)
    gopay = _new_account(auth_client, "GoPay")
    assert auth_client.get("/auth/me").json()["default_account_id"] == cash  # first account

    assert auth_client.put("/accounts/default", json={"account_id": gopay}).status_code == 204
    assert auth_client.get("/auth/me").json()["default_account_id"] == gopay

    prev = auth_client.post("/transactions/quick/preview", json={"text": "makan 15k"}).json()
    assert prev["account"]["id"] == gopay
    saved = auth_client.post("/transactions/quick", json={"text": "makan 15k"}).json()
    assert saved["account_id"] == gopay


def test_explicit_account_wins_over_default(auth_client):
    cash = _acc(auth_client)
    gopay = _new_account(auth_client, "GoPay")
    auth_client.put("/accounts/default", json={"account_id": gopay})
    prev = auth_client.post(
        "/transactions/quick/preview", json={"text": "makan 15k", "account_id": cash}
    ).json()
    assert prev["account"]["id"] == cash
    saved = auth_client.post("/transactions/quick", json={"text": "makan 15k", "account_id": cash})
    assert saved.json()["account_id"] == cash


def test_foreign_or_missing_account_is_422(auth_client, make_client):
    auth_client.post("/admin/users", json={"username": "bob", "password": "bobpass123"})
    bob = make_client("bob", "bobpass123")
    foreign = _acc(auth_client)  # admin's Cash
    for body in ({"account_id": foreign}, {"account_id": 99999}):
        r = bob.put("/accounts/default", json=body)
        assert r.status_code == 422 and r.json()["detail"] == "Akun tidak ditemukan"
    r = bob.post("/transactions/quick", json={"text": "makan 15k", "account_id": foreign})
    assert r.status_code == 422 and r.json()["detail"] == "Akun tidak ditemukan"
    r = bob.post("/transactions/quick/preview", json={"text": "makan 15k", "account_id": foreign})
    assert r.status_code == 422
    r = bob.post("/transactions/quick/preview-batch", json={"lines": ["a 1k"], "account_id": foreign})
    assert r.status_code == 422


def test_deleted_default_falls_back_to_first_account(auth_client):
    cash = _acc(auth_client)
    gopay = _new_account(auth_client, "GoPay")
    auth_client.put("/accounts/default", json={"account_id": gopay})
    assert auth_client.delete(f"/accounts/{gopay}").status_code == 204
    assert auth_client.get("/auth/me").json()["default_account_id"] == cash
    saved = auth_client.post("/transactions/quick", json={"text": "makan 15k"}).json()
    assert saved["account_id"] == cash


def test_bot_quick_add_uses_default_account(auth_client, db):
    gopay = _new_account(auth_client, "GoPay")
    auth_client.put("/accounts/default", json={"account_id": gopay})
    user = db.scalar(select(User))
    user.telegram_chat_id = str(CHAT)
    db.commit()
    handle_update({"message": {"chat": {"id": CHAT}, "text": "makan 15k", "message_id": 1}}, db, FakeTG())
    tx = db.scalar(select(Transaction))
    assert tx.source == "telegram" and tx.account_id == gopay


# --- totals and filters ------------------------------------------------------

def test_totals_cover_all_rows_not_just_the_page(auth_client):
    cash = _acc(auth_client)
    gopay = _new_account(auth_client, "GoPay")
    makan, gaji = _cat(auth_client, "Makan"), _cat(auth_client, "Gaji/Freelance")
    _tx(auth_client, 10_000, category_id=makan, account_id=cash)
    _tx(auth_client, 25_000, category_id=makan, account_id=cash)
    _tx(auth_client, 100_000, "income", category_id=gaji, account_id=cash)
    _tx(auth_client, 40_000, "income", category_id=gaji, account_id=cash)
    r = auth_client.post(
        "/transactions/transfer", json={"amount": 500_000, "account_id": cash, "dest_account_id": gopay}
    )
    assert r.status_code == 201

    body = auth_client.get("/transactions", params={"limit": 1}).json()
    assert len(body["items"]) == 1 and body["total"] == 5
    assert (body["total_in"], body["total_out"], body["net"]) == (140_000, 35_000, 105_000)

    f = auth_client.get("/transactions", params={"category_id": makan}).json()
    assert (f["total"], f["total_in"], f["total_out"], f["net"]) == (2, 0, 35_000, -35_000)


def test_filters(auth_client):
    cash = _acc(auth_client)
    gopay = _new_account(auth_client, "GoPay")
    makan, jajan = _cat(auth_client, "Makan"), _cat(auth_client, "Jajan")
    a = _tx(auth_client, 10_000, at="2026-03-09T23:59:00+07:00", category_id=makan, account_id=cash)
    b = _tx(auth_client, 20_000, at="2026-03-10T00:00:00+07:00", category_id=jajan, account_id=cash,
            description="kopi", note="dengan Rina")
    c = _tx(auth_client, 30_000, at="2026-03-10T23:59:00+07:00", category_id=makan, account_id=cash,
            source="telegram")
    d = _tx(auth_client, 40_000, at="2026-03-11T00:00:00+07:00", category_id=jajan, account_id=cash)
    t = auth_client.post("/transactions/transfer", json={
        "amount": 50_000, "account_id": cash, "dest_account_id": gopay,
        "occurred_at": "2026-03-12T10:00:00+07:00"}).json()
    get = auth_client.get

    # repeatable categories; a single value still works
    both = get("/transactions", params=[("category_id", makan), ("category_id", jajan)])
    assert sorted(_ids(both)) == sorted([a["id"], b["id"], c["id"], d["id"]])
    assert sorted(_ids(get("/transactions", params={"category_id": jajan}))) == sorted([b["id"], d["id"]])

    # an account matches the source or the destination of a transfer
    assert _ids(get("/transactions", params={"account_id": gopay})) == [t["id"]]
    assert t["id"] in _ids(get("/transactions", params={"account_id": cash}))

    # inclusive local days
    assert sorted(_ids(get("/transactions", params={"from": "2026-03-10", "to": "2026-03-10"}))) == sorted(
        [b["id"], c["id"]])
    assert sorted(_ids(get("/transactions", params={"from": "2026-03-11"}))) == sorted([d["id"], t["id"]])
    assert sorted(_ids(get("/transactions", params={"to": "2026-03-09"}))) == [a["id"]]

    # amount range, source, q on description and note
    assert sorted(_ids(get("/transactions", params={"amount_min": 20_000, "amount_max": 40_000}))) == sorted(
        [b["id"], c["id"], d["id"]])
    assert _ids(get("/transactions", params={"source": "telegram"})) == [c["id"]]
    assert _ids(get("/transactions", params=[("source", "telegram"), ("source", "ocr")])) == [c["id"]]
    assert _ids(get("/transactions", params={"q": "kopi"})) == [b["id"]]
    assert _ids(get("/transactions", params={"q": "rina"})) == [b["id"]]

    # sort orders
    every = [a["id"], b["id"], c["id"], d["id"], t["id"]]
    assert _ids(get("/transactions")) == every[::-1]  # date_desc is the default
    assert _ids(get("/transactions", params={"sort": "date_asc"})) == every
    assert _ids(get("/transactions", params={"sort": "amount_desc"})) == [
        t["id"], d["id"], c["id"], b["id"], a["id"]]
    assert _ids(get("/transactions", params={"sort": "amount_asc"})) == every


def test_filter_errors(auth_client):
    r = auth_client.get("/transactions", params={"month": "2026-03", "from": "2026-03-01"})
    assert r.status_code == 422
    assert r.json()["detail"] == "Pilih periode atau rentang tanggal, salah satu saja"
    r = auth_client.get("/transactions", params={"from": "2026-03-05", "to": "2026-03-01"})
    assert r.status_code == 422 and r.json()["detail"] == "Tanggal awal harus sebelum tanggal akhir"
    assert auth_client.get("/transactions", params={"amount_min": 9, "amount_max": 3}).status_code == 422
    assert auth_client.get("/transactions", params={"amount_min": 0}).status_code == 422
    assert auth_client.get("/transactions", params={"sort": "nope"}).status_code == 422
    assert auth_client.get("/transactions", params={"source": "nope"}).status_code == 422
    too_many = [("category_id", i) for i in range(1, 52)]
    assert auth_client.get("/transactions", params=too_many).status_code == 422
    assert auth_client.get("/transactions", params=too_many[:50]).status_code == 200


def test_note_roundtrip_and_source_is_bounded(auth_client):
    t = _tx(auth_client, 5_000, note="catatan panjang")
    assert t["note"] == "catatan panjang" and t["receipt_id"] is None
    r = auth_client.patch(f"/transactions/{t['id']}", json={"note": "diubah"})
    assert r.json()["note"] == "diubah"
    r = auth_client.post("/transactions", json={"amount": 1000, "source": "bogus"})
    assert r.status_code == 422
    r = auth_client.post("/transactions", json={"amount": 1000, "note": "x" * 2001})
    assert r.status_code == 422


# --- bulk --------------------------------------------------------------------

def test_bulk_set_category_records_revisions_and_learns(auth_client, db):
    jajan = _cat(auth_client, "Jajan")
    txs = [_tx(auth_client, 1000 * (i + 1), description=f"zorbax {i}") for i in range(3)]
    r = auth_client.post("/transactions/bulk", json={
        "ids": [t["id"] for t in txs], "action": "set_category", "category_id": jajan})
    assert r.status_code == 200 and r.json() == {"count": 3}
    for t in txs:
        assert auth_client.get(f"/transactions/{t['id']}").json()["category_id"] == jajan
    revs = _revisions(db)
    assert len(revs) == 3 and {x.action for x in revs} == {"update"} and {x.source for x in revs} == {"web"}
    db.expire_all()
    assert db.scalar(
        select(func.count()).select_from(KeywordRule).where(KeywordRule.keyword == "zorbax")
    ) == 1


def test_bulk_unchanged_rows_are_not_counted(auth_client, db):
    jajan = _cat(auth_client, "Jajan")
    same = _tx(auth_client, 1000, category_id=jajan)
    other = _tx(auth_client, 2000)
    r = auth_client.post("/transactions/bulk", json={
        "ids": [same["id"], other["id"]], "action": "set_category", "category_id": jajan})
    assert r.json() == {"count": 1}
    assert len(_revisions(db)) == 1
    # null clears the category
    r = auth_client.post("/transactions/bulk", json={
        "ids": [same["id"]], "action": "set_category", "category_id": None})
    assert r.json() == {"count": 1}
    assert auth_client.get(f"/transactions/{same['id']}").json()["category_id"] is None


def test_bulk_foreign_id_is_404_and_changes_nothing(auth_client, make_client, db):
    auth_client.post("/admin/users", json={"username": "bob", "password": "bobpass123"})
    bob = make_client("bob", "bobpass123")
    bob_tx = _tx(bob, 9_000)
    mine = _tx(auth_client, 1000)
    jajan = _cat(auth_client, "Jajan")
    r = auth_client.post("/transactions/bulk", json={
        "ids": [mine["id"], bob_tx["id"]], "action": "set_category", "category_id": jajan})
    assert r.status_code == 404 and r.json()["detail"] == "Transaksi tidak ditemukan"
    assert auth_client.get(f"/transactions/{mine['id']}").json()["category_id"] == mine["category_id"]
    assert _revisions(db) == []
    r = auth_client.post("/transactions/bulk", json={"ids": [mine["id"], bob_tx["id"]], "action": "delete"})
    assert r.status_code == 404
    assert bob.get(f"/transactions/{bob_tx['id']}").status_code == 200


def test_bulk_transfer_in_set_category_is_422(auth_client, db):
    cash, gopay = _acc(auth_client), _new_account(auth_client, "GoPay")
    t = auth_client.post("/transactions/transfer", json={
        "amount": 1000, "account_id": cash, "dest_account_id": gopay}).json()
    plain = _tx(auth_client, 1000)
    r = auth_client.post("/transactions/bulk", json={
        "ids": [plain["id"], t["id"]], "action": "set_category", "category_id": _cat(auth_client, "Jajan")})
    assert r.status_code == 422 and r.json()["detail"] == "Transfer tidak punya kategori"
    assert _revisions(db) == []


def test_bulk_set_account_and_its_rules(auth_client, db):
    cash, gopay = _acc(auth_client), _new_account(auth_client, "GoPay")
    a, b = _tx(auth_client, 1000, account_id=cash), _tx(auth_client, 2000, account_id=gopay)
    r = auth_client.post("/transactions/bulk", json={
        "ids": [a["id"], b["id"]], "action": "set_account", "account_id": gopay})
    assert r.json() == {"count": 1}
    assert auth_client.get(f"/transactions/{a['id']}").json()["account_id"] == gopay
    assert len(_revisions(db)) == 1

    t = auth_client.post("/transactions/transfer", json={
        "amount": 1000, "account_id": cash, "dest_account_id": gopay}).json()
    r = auth_client.post("/transactions/bulk", json={
        "ids": [t["id"], b["id"]], "action": "set_account", "account_id": gopay})
    assert r.status_code == 422 and r.json()["detail"] == "Akun asal dan tujuan harus beda"

    r = auth_client.post("/transactions/bulk", json={"ids": [a["id"]], "action": "set_account", "account_id": 99999})
    assert r.status_code == 422 and r.json()["detail"] == "Akun tidak ditemukan"
    # body shape
    assert auth_client.post("/transactions/bulk", json={"ids": [a["id"]], "action": "set_account"}).status_code == 422
    assert auth_client.post("/transactions/bulk", json={"ids": [a["id"]], "action": "set_category"}).status_code == 422
    assert auth_client.post("/transactions/bulk", json={"ids": [a["id"], a["id"]], "action": "delete"}).status_code == 422
    assert auth_client.post("/transactions/bulk", json={"ids": [], "action": "delete"}).status_code == 422


def test_bulk_delete_writes_delete_revisions(auth_client, db):
    a, b = _tx(auth_client, 1000), _tx(auth_client, 2000)
    r = auth_client.post("/transactions/bulk", json={"ids": [a["id"], b["id"]], "action": "delete"})
    assert r.json() == {"count": 2}
    assert auth_client.get("/transactions").json()["total"] == 0
    revs = _revisions(db)
    assert [x.action for x in revs] == ["delete", "delete"]
    assert {x.old_row["amount"] for x in revs} == {1000, 2000}


# --- Catat banyak ------------------------------------------------------------

def test_preview_batch_keeps_order_and_marks_unreadable(auth_client):
    gopay = _new_account(auth_client, "GoPay")
    lines = ["makan 15k", "kopi 20rb", "halo apa kabar", "", "gaji 3jt"]
    r = auth_client.post("/transactions/quick/preview-batch", json={"lines": lines, "account_id": gopay})
    assert r.status_code == 200
    items = r.json()["items"]
    assert [i["line"] for i in items] == lines
    assert [i["readable"] for i in items] == [True, True, False, False, True]
    assert items[0]["amount"] == 15_000 and items[0]["account"]["id"] == gopay
    assert items[4]["type"] == "income"
    assert auth_client.get("/transactions").json()["total"] == 0  # saves nothing
    assert auth_client.post("/transactions/quick/preview-batch", json={"lines": []}).status_code == 422
    assert auth_client.post("/transactions/quick/preview-batch", json={"lines": ["x" * 256]}).status_code == 422
    assert auth_client.post(
        "/transactions/quick/preview-batch", json={"lines": ["a 1k"] * 101}).status_code == 422


def test_batch_save_in_order(auth_client):
    cash = _acc(auth_client)
    items = [
        {"amount": 1000 * (i + 1), "type": "expense", "account_id": cash, "description": f"d{i}",
         "source": "web", "raw_input": f"d{i} {i + 1}k", "occurred_at": "2026-03-10T12:00:00+07:00"}
        for i in range(5)
    ]
    r = auth_client.post("/transactions/batch", json={"items": items})
    assert r.status_code == 201, r.text
    assert [t["amount"] for t in r.json()] == [1000, 2000, 3000, 4000, 5000]
    assert auth_client.get("/transactions").json()["total"] == 5


def test_batch_with_foreign_category_saves_nothing(auth_client, make_client):
    auth_client.post("/admin/users", json={"username": "bob", "password": "bobpass123"})
    bob = make_client("bob", "bobpass123")
    foreign = _cat(bob, "Makan")
    items = [{"amount": 1000, "type": "expense"} for _ in range(5)]
    items[2]["category_id"] = foreign
    r = auth_client.post("/transactions/batch", json={"items": items})
    assert r.status_code == 422 and r.json()["detail"] == "Kategori tidak ditemukan"
    assert auth_client.get("/transactions").json()["total"] == 0
    assert auth_client.post("/transactions/batch", json={"items": []}).status_code == 422


# --- revisions view ----------------------------------------------------------

def test_revisions_newest_first_with_old_values(auth_client, make_client):
    t = _tx(auth_client, 1000, description="awal", note="n1")
    auth_client.patch(f"/transactions/{t['id']}", json={"amount": 2000})
    auth_client.patch(f"/transactions/{t['id']}", json={"amount": 3000, "note": "n2"})
    r = auth_client.get(f"/transactions/{t['id']}/revisions")
    assert r.status_code == 200
    revs = r.json()
    assert [x["old"]["amount"] for x in revs] == [2000, 1000]  # newest first
    assert revs[0]["old"]["note"] == "n1" and revs[0]["action"] == "update" and revs[0]["source"] == "web"
    assert set(revs[0]["old"]) == {"amount", "type", "category_id", "account_id",
                                   "dest_account_id", "description", "note", "occurred_at"}
    assert revs[1]["old"]["description"] == "awal" and revs[0]["changed_at"]

    auth_client.post("/admin/users", json={"username": "bob", "password": "bobpass123"})
    bob = make_client("bob", "bobpass123")
    r = bob.get(f"/transactions/{t['id']}/revisions")
    assert r.status_code == 404 and r.json()["detail"] == "Transaksi tidak ditemukan"
    assert auth_client.get("/transactions/99999/revisions").status_code == 404


def test_revision_from_before_the_note_column_reads_as_null(auth_client, db, uid):
    t = _tx(auth_client, 1000)
    db.add(TransactionRevision(
        transaction_id=t["id"], user_id=uid, action="update", source="web",
        old_row={"amount": 500, "type": "expense"}))  # no "note" key, like a pre-0005 row
    db.commit()
    old = auth_client.get(f"/transactions/{t['id']}/revisions").json()[0]["old"]
    assert old["amount"] == 500 and old["note"] is None and old["category_id"] is None


# --- export ------------------------------------------------------------------

def test_export_with_filter_has_note_column(auth_client):
    makan, jajan = _cat(auth_client, "Makan"), _cat(auth_client, "Jajan")
    _tx(auth_client, 1000, category_id=makan, description="nasi", note="catatan satu")
    _tx(auth_client, 2000, category_id=jajan, description="kopi")
    r = auth_client.get("/export", params={"category_id": makan})
    assert r.status_code == 200
    lines = r.text.strip().splitlines()
    assert lines[0] == "tanggal,tipe,kategori,akun,deskripsi,catatan,jumlah,sumber"
    assert len(lines) == 2 and "catatan satu" in lines[1] and "nasi" in lines[1]
    assert 'filename="tomo-semua.csv"' in r.headers["content-disposition"]

    r = auth_client.get("/export", params={"from": "2026-03-01", "to": "2026-03-31"})
    assert 'filename="tomo-2026-03-01_2026-03-31.csv"' in r.headers["content-disposition"]
    assert len(r.text.strip().splitlines()) == 3
    r = auth_client.get("/export", params={"month": "2026-03"})
    assert 'filename="tomo-2026-03.csv"' in r.headers["content-disposition"]
    assert auth_client.get("/export", params={"month": "2026-03", "to": "2026-03-31"}).status_code == 422


def test_transfer_with_optional_fee_debits_source_and_records_expense(auth_client):
    cash = auth_client.get("/accounts").json()[0]
    bca = auth_client.post("/accounts", json={"name": "BCA", "type": "bank", "balance": 500_000}).json()
    r = auth_client.post(
        "/transactions/transfer",
        json={"amount": 200_000, "fee": 2_500, "account_id": bca["id"], "dest_account_id": cash["id"]},
    )
    assert r.status_code == 201
    accs = {a["id"]: a["balance"] for a in auth_client.get("/accounts").json()}
    assert accs[bca["id"]] == 297_500  # 500k - 200k transfer - 2.5k fee
    assert accs[cash["id"]] == 200_000
    txs = auth_client.get("/transactions").json()["items"]
    assert any(t["type"] == "expense" and t["amount"] == 2_500 and "Biaya transfer" in (t["description"] or "") for t in txs)


def test_quick_preview_detects_account_from_text(auth_client):
    qris = auth_client.post("/accounts", json={"name": "QRIS", "type": "ewallet"}).json()
    r = auth_client.post("/transactions/quick/preview", json={"text": "kopi fore 28k qris"})
    assert r.status_code == 200
    body = r.json()
    assert body["readable"] is True
    assert body["amount"] == 28_000
    assert body["description"] == "kopi fore"
    assert body["account"]["id"] == qris["id"]


def test_quick_detects_transfer_and_pindahin(auth_client):
    cash = auth_client.get("/accounts").json()[0]
    bca = auth_client.post("/accounts", json={"name": "BCA", "type": "bank", "balance": 500_000}).json()

    prev = auth_client.post("/transactions/quick/preview", json={"text": "pindahin bca ke cash 150k"}).json()
    assert prev["readable"] is True
    assert prev["type"] == "transfer"
    assert prev["amount"] == 150_000
    assert prev["account"]["id"] == bca["id"]
    assert prev["dest_account"]["id"] == cash["id"]
    assert prev["category"] is None

    saved = auth_client.post("/transactions/quick", json={"text": "pindahin bca ke cash 150k"})
    assert saved.status_code == 201
    tx = saved.json()
    assert tx["type"] == "transfer"
    assert tx["account_id"] == bca["id"] and tx["dest_account_id"] == cash["id"]

    # Unknown account in a transfer line is unreadable with a helpful error, never an expense
    bad = auth_client.post("/transactions/quick/preview", json={"text": "tf bca dana 50k"}).json()
    assert bad["readable"] is False and "dana" in (bad["error"] or "")


def test_quick_transfer_admin_vs_potong_fee(auth_client):
    bni = auth_client.post("/accounts", json={"name": "Bank BNI", "type": "bank", "balance": 1_000_000}).json()
    gopay = auth_client.post("/accounts", json={"name": "GoPay", "type": "ewallet", "balance": 0}).json()

    # "admin 5k" -> BNI -205k, GoPay +200k
    p1 = auth_client.post("/transactions/quick/preview", json={"text": "transfer bni ke gopay 200k admin 5k"}).json()
    assert p1["readable"] is True and p1["type"] == "transfer"
    assert p1["amount"] == 200_000 and p1["fee"] == 5_000 and p1["fee_deducted"] is False
    assert auth_client.post("/transactions/quick", json={"text": "transfer bni ke gopay 200k admin 5k"}).status_code == 201
    accs = {a["id"]: a["balance"] for a in auth_client.get("/accounts").json()}
    assert accs[bni["id"]] == 795_000 and accs[gopay["id"]] == 200_000

    # "potong 5k" -> BNI -200k, GoPay +195k
    p2 = auth_client.post("/transactions/quick/preview", json={"text": "transfer bni ke gopay 200k potong 5k"}).json()
    assert p2["readable"] is True and p2["type"] == "transfer"
    assert p2["amount"] == 200_000 and p2["fee"] == 5_000 and p2["fee_deducted"] is True
    assert auth_client.post("/transactions/quick", json={"text": "transfer bni ke gopay 200k potong 5k"}).status_code == 201
    accs = {a["id"]: a["balance"] for a in auth_client.get("/accounts").json()}
    assert accs[bni["id"]] == 595_000 and accs[gopay["id"]] == 395_000


def test_uncategorised_create_batch_and_patch_default_to_lainnya(auth_client, db):
    exp = _tx(auth_client, 15_000, type="expense", description="beli sesuatu")
    assert exp["category"] is not None
    assert exp["category"]["name"] == "Lainnya" and exp["category"]["type"] == "expense"

    inc = _tx(auth_client, 50_000, type="income", description="bonus dadakan")
    assert inc["category"] is not None
    assert inc["category"]["name"] == "Lainnya" and inc["category"]["type"] == "income"

    # Batch create without category_id also defaults to Lainnya
    batch = auth_client.post(
        "/transactions/batch",
        json={
            "items": [
                {"amount": 10_000, "type": "expense", "description": "parkir"},
                {"amount": 25_000, "type": "income", "description": "refund"},
            ]
        },
    )
    assert batch.status_code == 201
    b_exp, b_inc = batch.json()
    assert b_exp["category"]["name"] == "Lainnya" and b_exp["category"]["type"] == "expense"
    assert b_inc["category"]["name"] == "Lainnya" and b_inc["category"]["type"] == "income"

    # PATCH clearing category_id falls back to Lainnya without teaching keyword_rules
    makan = _cat(auth_client, "Makan")
    t = _tx(auth_client, 20_000, type="expense", category_id=makan, description="uniquewordxyz")
    patched = auth_client.patch(f"/transactions/{t['id']}", json={"category_id": None}).json()
    assert patched["category"]["name"] == "Lainnya" and patched["category"]["type"] == "expense"
    assert db.scalar(
        select(func.count()).select_from(KeywordRule).where(KeywordRule.keyword == "uniquewordxyz")
    ) == 0

    # Switching type with category_id=None assigns the new type's Lainnya
    switched = auth_client.patch(
        f"/transactions/{t['id']}", json={"type": "income", "category_id": None}
    ).json()
    assert switched["category"]["name"] == "Lainnya" and switched["category"]["type"] == "income"

    # Transfers still keep category_id=None
    cash, gopay = _acc(auth_client), _new_account(auth_client, "GoPay")
    tf = auth_client.post(
        "/transactions/transfer", json={"amount": 10_000, "account_id": cash, "dest_account_id": gopay}
    ).json()
    assert tf["category_id"] is None


def test_patch_transfer_dest_account_updates_balances_and_validates(auth_client):
    cash = _acc(auth_client)
    gopay = _new_account(auth_client, "GoPay")
    bca = _new_account(auth_client, "BCA")
    tf = auth_client.post(
        "/transactions/transfer",
        json={"amount": 50_000, "account_id": cash, "dest_account_id": gopay},
    ).json()

    # Change destination from GoPay to BCA
    r = auth_client.patch(f"/transactions/{tf['id']}", json={"dest_account_id": bca})
    assert r.status_code == 200
    assert r.json()["dest_account_id"] == bca
    accs = {a["id"]: a["balance"] for a in auth_client.get("/accounts").json()}
    assert accs[cash] == -50_000 and accs[gopay] == 0 and accs[bca] == 50_000

    # Same source and destination is refused
    r = auth_client.patch(f"/transactions/{tf['id']}", json={"dest_account_id": cash})
    assert r.status_code == 422 and r.json()["detail"] == "Akun asal dan tujuan harus beda"

    # Setting dest_account_id on a non-transfer is refused
    exp = _tx(auth_client, 10_000, type="expense", account_id=cash)
    r = auth_client.patch(f"/transactions/{exp['id']}", json={"dest_account_id": bca})
    assert r.status_code == 422 and r.json()["detail"] == "Akun tujuan hanya untuk transfer"





