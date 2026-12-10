from copy import deepcopy

from conftest import create_expense


def test_json_round_trip_and_csv(client):
    create_expense(client)
    before = client.get("/api/data/export/json").json()
    preview = client.post("/api/data/import/preview", json={"payload": before})
    assert preview.status_code == 200
    imported = client.post("/api/data/import", json={"payload": before, "confirm": True})
    assert imported.status_code == 200
    after = client.get("/api/data/export/json").json()
    assert before["data"] == after["data"]
    csv_result = client.get("/api/data/export/csv")
    assert csv_result.status_code == 200
    assert csv_result.content.startswith(b"\xef\xbb\xbf")
    assert "TRANSACTION" in csv_result.text


def test_invalid_backup_does_not_replace_data(client):
    create_expense(client)
    before = client.get("/api/data/export/json").json()
    broken = deepcopy(before)
    broken["data"]["transactions"][0]["amount_cents"] = 0
    result = client.post("/api/data/import", json={"payload": broken, "confirm": True})
    assert result.status_code == 422
    after = client.get("/api/data/export/json").json()
    assert before["data"] == after["data"]


def test_orphan_refund_is_rejected(client):
    backup = client.get("/api/data/export/json").json()
    backup["data"]["refunds"].append({
        "id": "orphan", "transaction_id": "missing", "amount_cents": 100,
        "refunded_on": "2025-01-01", "payment_method_id": None, "note": "",
        "created_at": "2025-01-01T00:00:00Z", "updated_at": "2025-01-01T00:00:00Z",
        "deleted_at": None, "request_id": "orphan-request",
    })
    result = client.post("/api/data/import/preview", json={"payload": backup})
    assert result.status_code == 422


def test_invalid_category_reference_is_rejected_before_import(client):
    create_expense(client)
    backup = client.get("/api/data/export/json").json()
    backup["data"]["transactions"][0]["category_id"] = "missing-category"
    result = client.post("/api/data/import/preview", json={"payload": backup})
    assert result.status_code == 422


def test_import_succeeds_when_child_categories_precede_parents(client):
    create_expense(client)
    backup = client.get("/api/data/export/json").json()
    reordered = deepcopy(backup)
    reordered["data"]["categories"].sort(key=lambda item: item["parent_id"] is None)
    assert reordered["data"]["categories"][0]["parent_id"] is not None
    result = client.post("/api/data/import", json={"payload": reordered, "confirm": True})
    assert result.status_code == 200
    assert client.get("/api/transactions").json()["count"] == 1
