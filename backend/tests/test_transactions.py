from conftest import create_expense


def test_amount_is_integer_cents_and_request_is_idempotent(client):
    first = create_expense(client, amount=1, request_id="request-one-cent")
    second = client.post("/api/transactions", json={
        "type": "EXPENSE", "amount_cents": 1, "category_id": "expense-shopping",
        "occurred_on": "2025-11-28", "tag_ids": [], "request_id": "request-one-cent",
    })
    assert second.status_code == 201
    assert second.json()["id"] == first["id"]
    assert client.get("/api/transactions").json()["count"] == 1


def test_category_and_subcategory_must_match(client):
    response = client.post("/api/transactions", json={
        "type": "EXPENSE", "amount_cents": 100, "category_id": "expense-shopping",
        "subcategory_id": "expense-food-1", "occurred_on": "2025-11-28",
        "tag_ids": [], "request_id": "request-bad-category",
    })
    assert response.status_code == 422


def test_soft_delete_and_restore(client):
    item = create_expense(client)
    assert client.delete(f"/api/transactions/{item['id']}").status_code == 200
    assert client.get("/api/transactions").json()["count"] == 0
    restored = client.post(f"/api/transactions/{item['id']}/restore")
    assert restored.status_code == 200
    assert client.get("/api/transactions").json()["count"] == 1
