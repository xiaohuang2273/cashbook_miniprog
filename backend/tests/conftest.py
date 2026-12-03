import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

import db as database
import main


@pytest.fixture()
def client(tmp_path, monkeypatch):
    database.DB_PATH = tmp_path / "test.db"
    monkeypatch.setattr(main, "AUTH_DISABLED", True)
    monkeypatch.setattr(main, "APP_ENV", "test")
    with TestClient(main.app) as test_client:
        yield test_client


def create_expense(client, amount=50_000, occurred_on="2025-11-28", request_id="request-expense-0001"):
    response = client.post("/api/transactions", json={
        "type": "EXPENSE", "amount_cents": amount, "category_id": "expense-shopping",
        "occurred_on": occurred_on, "note": "衣服", "tag_ids": [], "request_id": request_id,
    })
    assert response.status_code == 201, response.text
    return response.json()
