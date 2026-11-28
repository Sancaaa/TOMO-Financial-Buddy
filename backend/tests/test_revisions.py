"""D-27: the old version of a transaction is kept on every edit and delete.

The bot paths (sc:, del:, /undo) are tested in test_bot.py, next to its fixtures.
"""

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError

from app.core.database import SessionLocal, engine
from app.models import Transaction, TransactionRevision
from app.services.revisions import record_revision

# The same statement as "Restore a transaction" in docs/deploy.md ({rev} is the
# revision id). It is tested here so the documented step is known to work.
RESTORE_SQL = """
INSERT INTO transactions
    (id, user_id, amount, type, category_id, account_id, dest_account_id, receipt_id,
     description, occurred_at, source, raw_input, created_at)
SELECT
    r.transaction_id, r.user_id,
    json_extract(r.old_row, '$.amount'),
    json_extract(r.old_row, '$.type'),
    (SELECT id FROM categories WHERE id = json_extract(r.old_row, '$.category_id')),
    (SELECT id FROM accounts   WHERE id = json_extract(r.old_row, '$.account_id')),
    (SELECT id FROM accounts   WHERE id = json_extract(r.old_row, '$.dest_account_id')),
    (SELECT id FROM receipts   WHERE id = json_extract(r.old_row, '$.receipt_id')),
    json_extract(r.old_row, '$.description'),
    replace(substr(json_extract(r.old_row, '$.occurred_at'), 1, 26), 'T', ' '),
    json_extract(r.old_row, '$.source'),
    json_extract(r.old_row, '$.raw_input'),
    replace(substr(json_extract(r.old_row, '$.created_at'), 1, 26), 'T', ' ')
FROM transaction_revisions r
WHERE r.id = {rev} AND r.action = 'delete';
"""


def _revisions() -> list[TransactionRevision]:
    with SessionLocal() as s:
        return list(s.scalars(select(TransactionRevision).order_by(TransactionRevision.id)))


def _make(auth_client, **extra) -> dict:
    body = {
        "amount": 15000,
        "type": "expense",
        "description": "makan",
        "occurred_at": "2026-03-05T10:00:00+00:00",
        **extra,
    }
    r = auth_client.post("/transactions", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def _category(auth_client, name: str) -> int:
    return next(c for c in auth_client.get("/categories").json() if c["name"] == name)["id"]


def test_create_writes_no_revision(auth_client):
    _make(auth_client)
    auth_client.post("/transactions/quick", json={"text": "kopi 10k"})
    assert _revisions() == []


def test_patch_writes_one_update_revision_with_the_old_values(auth_client):
    makan = _category(auth_client, "Makan")
    tx = _make(auth_client, category_id=makan)

    r = auth_client.patch(f"/transactions/{tx['id']}", json={"amount": 20000, "description": "bakso"})
    assert r.status_code == 200 and r.json()["amount"] == 20000

    (rev,) = _revisions()
    assert (rev.transaction_id, rev.action, rev.source) == (tx["id"], "update", "web")
    assert rev.old_row["amount"] == 15000  # the OLD value, not the new one
    assert rev.old_row["description"] == "makan"
    assert rev.old_row["category_id"] == makan
    assert rev.old_row["occurred_at"] == "2026-03-05T10:00:00.000000+00:00"
    # every column of the transaction is kept
    assert set(rev.old_row) == {c.name for c in Transaction.__table__.columns}
    assert rev.changed_at is not None


def test_patch_that_changes_nothing_writes_no_revision(auth_client):
    tx = _make(auth_client)
    # same amount and description, and the same instant written in another zone
    r = auth_client.patch(
        f"/transactions/{tx['id']}",
        json={"amount": 15000, "description": "makan", "occurred_at": "2026-03-05T17:00:00+07:00"},
    )
    assert r.status_code == 200
    assert auth_client.patch(f"/transactions/{tx['id']}", json={}).status_code == 200
    assert _revisions() == []


def test_each_real_patch_adds_one_revision(auth_client):
    tx = _make(auth_client)
    auth_client.patch(f"/transactions/{tx['id']}", json={"amount": 16000})
    auth_client.patch(f"/transactions/{tx['id']}", json={"amount": 17000})
    revs = _revisions()
    assert [r.old_row["amount"] for r in revs] == [15000, 16000]


def test_rejected_patch_leaves_no_revision(auth_client):
    tx = _make(auth_client)
    r = auth_client.patch(f"/transactions/{tx['id']}", json={"amount": 99, "account_id": 999999})
    assert r.status_code == 422
    assert _revisions() == []
    assert auth_client.get(f"/transactions/{tx['id']}").json()["amount"] == 15000


def test_delete_writes_a_delete_revision_that_outlives_the_transaction(auth_client):
    tx = _make(auth_client)
    assert auth_client.delete(f"/transactions/{tx['id']}").status_code == 204
    assert auth_client.get(f"/transactions/{tx['id']}").status_code == 404

    (rev,) = _revisions()  # still there, although the transaction is gone (no FK)
    assert (rev.transaction_id, rev.action, rev.source) == (tx["id"], "delete", "web")
    assert rev.old_row["amount"] == 15000 and rev.old_row["description"] == "makan"


def test_delete_of_a_missing_transaction_writes_nothing(auth_client):
    # a 404 must not leave a revision behind
    assert auth_client.delete("/transactions/424242").status_code == 404
    assert _revisions() == []


def test_revisions_go_with_their_user(auth_client):
    auth_client.post("/admin/users", json={"username": "bob", "password": "bobpass123"})
    tok = auth_client.post("/auth/login", data={"username": "bob", "password": "bobpass123"}).json()
    hb = {"Authorization": f"Bearer {tok['access_token']}"}
    bob_id = next(u for u in auth_client.get("/admin/users").json() if u["username"] == "bob")["id"]

    mine = _make(auth_client)
    auth_client.delete(f"/transactions/{mine['id']}")
    bobs = auth_client.post("/transactions", json={"amount": 5000, "type": "expense"}, headers=hb).json()
    auth_client.delete(f"/transactions/{bobs['id']}", headers=hb)
    assert len(_revisions()) == 2

    assert auth_client.delete(f"/admin/users/{bob_id}").status_code == 204
    (left,) = _revisions()  # only the admin's history is left
    assert left.transaction_id == mine["id"]


def test_failed_commit_leaves_no_revision(db, uid):
    """The revision and the change share one commit: if the change fails, so does it."""
    tx = Transaction(user_id=uid, amount=1000, type="expense")
    db.add(tx)
    db.commit()

    record_revision(db, tx, "update", "web")
    tx.amount = None  # NOT NULL: the commit fails
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()

    assert db.scalars(select(TransactionRevision)).all() == []
    db.refresh(tx)
    assert tx.amount == 1000


def test_rollback_drops_the_revision(db, uid):
    tx = Transaction(user_id=uid, amount=1000, type="expense")
    db.add(tx)
    db.commit()

    record_revision(db, tx, "delete", "telegram")
    db.delete(tx)
    db.rollback()  # e.g. an error between the revision and the commit

    assert db.scalars(select(TransactionRevision)).all() == []
    assert db.get(Transaction, tx.id) is not None


def test_documented_restore_sql_brings_a_deleted_transaction_back(auth_client):
    makan = _category(auth_client, "Makan")
    tx = _make(auth_client, category_id=makan, account_id=auth_client.get("/accounts").json()[0]["id"])
    balance_before = auth_client.get("/accounts").json()[0]["balance"]
    auth_client.delete(f"/transactions/{tx['id']}")
    assert auth_client.get("/accounts").json()[0]["balance"] == 0

    (rev,) = _revisions()
    with engine.begin() as conn:
        conn.execute(text(RESTORE_SQL.format(rev=rev.id)))

    restored = auth_client.get(f"/transactions/{tx['id']}")
    assert restored.status_code == 200
    assert restored.json() == tx  # same id, amount, times, category, account
    # balances are computed, so the balance follows without any extra step (D-26)
    assert auth_client.get("/accounts").json()[0]["balance"] == balance_before


def test_restore_sql_drops_a_reference_that_no_longer_exists(auth_client):
    """A category deleted in the meantime would break the insert; the SQL uses NULL instead."""
    cat = auth_client.post("/categories", json={"name": "Sementara", "type": "expense"}).json()
    tx = _make(auth_client, category_id=cat["id"])
    auth_client.delete(f"/transactions/{tx['id']}")
    assert auth_client.delete(f"/categories/{cat['id']}").status_code == 204

    (rev,) = _revisions()
    with engine.begin() as conn:
        conn.execute(text(RESTORE_SQL.format(rev=rev.id)))

    assert auth_client.get(f"/transactions/{tx['id']}").json()["category_id"] is None
