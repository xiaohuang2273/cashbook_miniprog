import time

import db as database
from db import connect, transaction


def test_report_with_ten_thousand_transactions(client):
    connection = connect(database.DB_PATH)
    timestamp = "2025-06-01T00:00:00Z"
    values = [
        (f"perf-{index}", "EXPENSE", 100 + index % 10000, "expense-food", "2025-06-15", "", timestamp, timestamp, f"perf-request-{index}")
        for index in range(10_000)
    ]
    with transaction(connection, immediate=True):
        connection.executemany(
            "INSERT INTO transactions(id,type,amount_cents,category_id,occurred_on,note,created_at,updated_at,request_id) VALUES(?,?,?,?,?,?,?,?,?)",
            values,
        )
    connection.close()
    started = time.perf_counter()
    response = client.get("/api/reports?start=2025-06-01&end=2025-06-30&mode=attribution")
    elapsed = time.perf_counter() - started
    assert response.status_code == 200
    assert response.json()["totals"]["transaction_count"] == 10_000
    assert elapsed < 1.0, f"10,000 笔统计耗时 {elapsed:.3f}s"
