from conftest import create_expense
from concurrent.futures import ThreadPoolExecutor


def add_refund(client, transaction_id, amount, refunded_on, request_id):
    return client.post(f"/api/transactions/{transaction_id}/refunds", json={
        "amount_cents": amount, "refunded_on": refunded_on, "request_id": request_id,
    })


def test_multiple_refunds_and_over_refund_rejected(client):
    item = create_expense(client)
    assert add_refund(client, item["id"], 30_000, "2025-12-03", "refund-request-0001").status_code == 201
    assert add_refund(client, item["id"], 20_000, "2025-12-10", "refund-request-0002").status_code == 201
    detail = client.get(f"/api/transactions/{item['id']}").json()
    assert detail["net_amount_cents"] == 0
    assert detail["refund_status"] == "FULL"
    assert add_refund(client, item["id"], 1, "2025-12-10", "refund-request-0003").status_code == 409


def test_cross_month_dual_accounting_modes(client):
    item = create_expense(client)
    add_refund(client, item["id"], 30_000, "2025-12-03", "refund-request-cross")
    november_attr = client.get("/api/reports?start=2025-11-01&end=2025-11-30&mode=attribution").json()
    november_flow = client.get("/api/reports?start=2025-11-01&end=2025-11-30&mode=cashflow").json()
    december_flow = client.get("/api/reports?start=2025-12-01&end=2025-12-31&mode=cashflow").json()
    assert november_attr["totals"]["expense_cents"] == 20_000
    assert november_flow["totals"]["expense_cents"] == 50_000
    assert december_flow["totals"]["expense_cents"] == -30_000
    assert december_flow["totals"]["income_cents"] == 0


def test_deleted_refund_does_not_revive_with_transaction(client):
    item = create_expense(client)
    refund = add_refund(client, item["id"], 30_000, "2025-12-03", "refund-request-delete").json()
    client.delete(f"/api/refunds/{refund['id']}")
    client.delete(f"/api/transactions/{item['id']}")
    client.post(f"/api/transactions/{item['id']}/restore")
    detail = client.get(f"/api/transactions/{item['id']}").json()
    assert detail["refunded_cents"] == 0


def test_budget_is_released_by_later_refund(client):
    item = create_expense(client, amount=120_000, occurred_on="2025-11-10")
    budget = client.put("/api/budgets", json={"month": "2025-11", "scope": "TOTAL", "amount_cents": 100_000})
    assert budget.status_code == 200
    add_refund(client, item["id"], 30_000, "2025-12-03", "refund-request-budget")
    result = client.get("/api/reports?start=2025-11-01&end=2025-11-30&mode=attribution").json()
    assert result["budget"]["remaining_cents"] == 10_000


def test_concurrent_refunds_cannot_exceed_expense(client):
    item = create_expense(client)
    def submit(index):
        return add_refund(client, item["id"], 30_000, "2025-12-03", f"refund-concurrent-{index:04d}").status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = sorted(pool.map(submit, [1, 2]))
    assert statuses == [201, 409]


def test_empty_report_and_cross_year_range(client):
    empty = client.get("/api/reports?start=2024-12-30&end=2025-01-05&mode=attribution")
    assert empty.status_code == 200
    assert empty.json()["totals"]["expense_cents"] == 0
    assert empty.json()["categories"] == []
    assert empty.json()["summary"] == ["本期暂无支出记录。"]


def test_year_report_has_twelve_month_buckets(client):
    result = client.get("/api/reports?start=2025-01-01&end=2025-12-31&mode=attribution").json()
    assert result["trend_granularity"] == "month"
    assert len(result["trend"]) == 12
    assert result["trend"][0]["date"] == "2025-01"
    assert result["trend"][-1]["date"] == "2025-12"


def test_zero_previous_period_does_not_divide_by_zero(client):
    create_expense(client, amount=1000, occurred_on="2025-11-28")
    result = client.get("/api/reports?start=2025-11-24&end=2025-11-30&mode=attribution").json()
    assert result["comparison"]["status"] == "new"
    assert result["comparison"]["expense_change"] is None
