"""POST /transactions/quick/preview (D-42): the guess behind the Catat Cepat chips."""


def _count(auth_client) -> int:
    return auth_client.get("/transactions", params={"limit": 1}).json()["total"]


def test_preview_reads_amount_category_and_date(auth_client):
    resp = auth_client.post("/transactions/quick/preview", json={"text": "makan 15k"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["readable"] is True
    assert body["amount"] == 15_000
    assert body["type"] == "expense"
    assert body["description"] == "makan"
    assert body["category"]["name"] == "Makan"
    assert body["account"]["name"]  # the user's first account
    assert body["occurred_at"]


def test_preview_saves_nothing(auth_client):
    before = _count(auth_client)
    auth_client.post("/transactions/quick/preview", json={"text": "makan 15k"})
    assert _count(auth_client) == before


def test_preview_unreadable_is_200_not_an_error(auth_client):
    resp = auth_client.post("/transactions/quick/preview", json={"text": "halo apa kabar"})
    assert resp.status_code == 200
    assert resp.json() == {
        "readable": False,
        "amount": None,
        "type": None,
        "description": None,
        "occurred_at": None,
        "category": None,
        "account": None,
        "dest_account": None,
        "fee": 0,
        "fee_deducted": False,
        "error": None,
    }
    # an empty box (the user cleared the field) is also just "not readable"
    assert auth_client.post("/transactions/quick/preview", json={"text": ""}).json()["readable"] is False


def test_preview_matches_what_quick_add_saves(auth_client):
    text = "gaji 3jt kemarin"
    preview = auth_client.post("/transactions/quick/preview", json={"text": text}).json()
    saved = auth_client.post("/transactions/quick", json={"text": text}).json()
    assert preview["amount"] == saved["amount"] == 3_000_000
    assert preview["type"] == saved["type"] == "income"
    assert preview["category"]["id"] == saved["category_id"]
    assert preview["account"]["id"] == saved["account_id"]
    # same day (the parser may differ by microseconds because it reads "now" twice)
    assert preview["occurred_at"][:10] == saved["occurred_at"][:10]


def test_preview_does_not_learn(auth_client):
    # a correction teaches the categorizer; a preview must not change what it knows
    first = auth_client.post("/transactions/quick/preview", json={"text": "barang qwerty 15k"}).json()
    again = auth_client.post("/transactions/quick/preview", json={"text": "barang qwerty 15k"}).json()
    assert first["category"] == again["category"]


def test_preview_text_is_bounded(auth_client):
    resp = auth_client.post("/transactions/quick/preview", json={"text": "x" * 256})
    assert resp.status_code == 422


def test_preview_requires_login(client):
    resp = client.post("/transactions/quick/preview", json={"text": "makan 15k"})
    assert resp.status_code == 401


def test_preview_uses_only_the_callers_categories(auth_client, make_client):
    # the second user is created by the admin; their account must not see admin's data
    created = auth_client.post(
        "/admin/users", json={"username": "budi", "password": "budi-secret-1"}
    )
    assert created.status_code in (200, 201), created.text
    budi = make_client("budi", "budi-secret-1")
    body = budi.post("/transactions/quick/preview", json={"text": "makan 15k"}).json()
    assert body["readable"] is True
    me = budi.get("/categories").json()
    assert body["category"]["id"] in {c["id"] for c in me}
