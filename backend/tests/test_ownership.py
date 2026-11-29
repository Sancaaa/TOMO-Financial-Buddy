"""S4: every id taken from a request must belong to the caller."""
from sqlalchemy import select

from app.models import Budget, Category, Receipt, Transaction


def _bob(auth_client, make_client):
    r = auth_client.post("/admin/users", json={"username": "bob", "password": "bobpass123"})
    assert r.status_code == 201, r.text
    return make_client("bob", "bobpass123")


def _cat_id(client, name="Makan") -> int:
    return next(c for c in client.get("/categories").json() if c["name"] == name)["id"]


def _receipt(db, user_id) -> int:
    r = Receipt(user_id=user_id, file_path="x", ocr_status="done", merchant="Toko")
    db.add(r)
    db.commit()
    return r.id


def _bob_id(db) -> int:
    from app.models import User

    return db.scalar(select(User.id).where(User.username == "bob"))


# --- receipt_id on transactions ---


def test_transaction_rejects_foreign_receipt(auth_client, make_client, db, uid):
    bob = _bob(auth_client, make_client)
    foreign = _receipt(db, uid)  # admin's receipt
    r = bob.post("/transactions", json={"amount": 1000, "type": "expense", "receipt_id": foreign})
    assert r.status_code == 422
    assert r.json()["detail"] == "Struk tidak ditemukan"
    assert db.scalars(select(Transaction).where(Transaction.user_id == _bob_id(db))).first() is None


def test_transaction_accepts_own_receipt(auth_client, db, uid):
    own = _receipt(db, uid)
    r = auth_client.post("/transactions", json={"amount": 1000, "type": "expense", "receipt_id": own})
    assert r.status_code == 201
    assert db.get(Transaction, r.json()["id"]).receipt_id == own


# --- categories.parent_id ---


def test_category_create_rejects_foreign_parent(auth_client, make_client, db):
    bob = _bob(auth_client, make_client)
    r = bob.post("/categories", json={"name": "Anak", "parent_id": _cat_id(auth_client)})
    assert r.status_code == 422
    assert r.json()["detail"] == "Kategori induk tidak ditemukan"
    assert db.scalars(select(Category).where(Category.name == "Anak")).first() is None


def test_category_create_and_update_own_parent(auth_client):
    parent = _cat_id(auth_client)
    r = auth_client.post("/categories", json={"name": "Anak", "parent_id": parent})
    assert r.status_code == 201
    other = _cat_id(auth_client, "Transport")
    r = auth_client.patch(f"/categories/{other}", json={"parent_id": parent})
    assert r.status_code == 200 and r.json()["parent_id"] == parent


def test_category_update_rejects_foreign_parent_and_self(auth_client, make_client, db):
    bob = _bob(auth_client, make_client)
    mine = _cat_id(bob)
    r = bob.patch(f"/categories/{mine}", json={"parent_id": _cat_id(auth_client)})
    assert r.status_code == 422
    r = bob.patch(f"/categories/{mine}", json={"parent_id": mine})
    assert r.status_code == 422
    assert db.get(Category, mine).parent_id is None


# --- PUT /budgets ---


def test_put_budget_rejects_foreign_category_both_branches(auth_client, make_client, db):
    bob = _bob(auth_client, make_client)
    foreign = _cat_id(auth_client)
    r = bob.put("/budgets", json={"category_id": foreign, "amount": 500000})
    assert r.status_code == 422
    r = bob.put("/budgets", json={"category_id": foreign, "amount": 500000, "period": "2026-01"})
    assert r.status_code == 422
    assert db.get(Category, foreign).monthly_budget is None
    assert db.scalars(select(Budget).where(Budget.category_id == foreign)).first() is None


def test_put_budget_own_category_works(auth_client, db):
    own = _cat_id(auth_client)
    assert auth_client.put("/budgets", json={"category_id": own, "amount": 500000}).status_code == 204
    r = auth_client.put("/budgets", json={"category_id": own, "amount": 700000, "period": "2026-01"})
    assert r.status_code == 204
    assert db.scalars(select(Budget).where(Budget.category_id == own)).first().amount == 700000
