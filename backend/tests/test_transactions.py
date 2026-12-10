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


def test_only_deleted_and_purge_selected_and_all(client):
    active = create_expense(client, amount=1000, request_id="req-active")
    trash_one = create_expense(client, amount=2000, request_id="req-trash-1")
    trash_two = create_expense(client, amount=3000, request_id="req-trash-2")
    client.post(f"/api/transactions/{trash_one['id']}/refunds", json={
        "amount_cents": 500, "refunded_on": "2025-11-29", "request_id": "req-trash-1-refund",
    })
    assert client.delete(f"/api/transactions/{trash_one['id']}").status_code == 200
    assert client.delete(f"/api/transactions/{trash_two['id']}").status_code == 200

    only_deleted = client.get("/api/transactions?only_deleted=true").json()
    assert only_deleted["count"] == 2
    assert {x["id"] for x in only_deleted["items"]} == {trash_one["id"], trash_two["id"]}

    assert client.post("/api/transactions/purge", json={"ids": [], "all": False}).status_code == 422

    # Active transaction ID passed to purge must not be deleted
    purged_one = client.post("/api/transactions/purge", json={"ids": [active["id"], trash_one["id"]], "all": False})
    assert purged_one.status_code == 200
    assert purged_one.json()["deleted_count"] == 1
    assert client.get(f"/api/transactions/{active['id']}").status_code == 200
    assert client.get(f"/api/transactions/{trash_one['id']}?include_deleted=true").status_code == 404

    purged_all = client.post("/api/transactions/purge", json={"all": True})
    assert purged_all.status_code == 200
    assert purged_all.json()["deleted_count"] == 1
    assert client.get("/api/transactions?only_deleted=true").json()["count"] == 0
    assert client.get("/api/transactions").json()["count"] == 1
