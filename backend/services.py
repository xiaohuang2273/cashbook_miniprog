from __future__ import annotations

import calendar
import csv
import io
import json
import sqlite3
import uuid
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import HTTPException

from db import rows


TABLES = [
    "categories", "payment_methods", "tags", "transactions", "refunds",
    "transaction_tags", "templates", "template_tags", "budgets", "settings",
]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def as_date(value: date | str) -> str:
    return value.isoformat() if isinstance(value, date) else value


def fail(status: int, message: str) -> None:
    raise HTTPException(status_code=status, detail=message)


def get_row(connection: sqlite3.Connection, table: str, item_id: str, include_deleted: bool = False) -> dict:
    deleted_clause = "" if include_deleted or table not in {"transactions", "refunds"} else " AND deleted_at IS NULL"
    row = connection.execute(f"SELECT * FROM {table} WHERE id=?{deleted_clause}", (item_id,)).fetchone()
    if not row:
        fail(404, "记录不存在")
    return dict(row)


def validate_date_not_future(value: date | str) -> str:
    result = as_date(value)
    if result > datetime.now(ZoneInfo("Asia/Shanghai")).date().isoformat():
        fail(422, "发生日期不能晚于今天")
    return result


def validate_payment(connection: sqlite3.Connection, payment_id: str | None) -> None:
    if payment_id and not connection.execute("SELECT 1 FROM payment_methods WHERE id=?", (payment_id,)).fetchone():
        fail(422, "支付方式不存在")


def validate_tags(connection: sqlite3.Connection, tag_ids: list[str]) -> None:
    if not tag_ids:
        return
    placeholders = ",".join("?" for _ in tag_ids)
    count = connection.execute(f"SELECT count(*) FROM tags WHERE id IN ({placeholders})", tuple(tag_ids)).fetchone()[0]
    if count != len(set(tag_ids)):
        fail(422, "包含无效标签")


def validate_category(connection: sqlite3.Connection, kind: str, category_id: str, subcategory_id: str | None) -> None:
    category = connection.execute("SELECT * FROM categories WHERE id=?", (category_id,)).fetchone()
    if not category or category["parent_id"] is not None or category["type"] != kind:
        fail(422, "一级分类与收支类型不匹配")
    if subcategory_id:
        child = connection.execute("SELECT * FROM categories WHERE id=?", (subcategory_id,)).fetchone()
        if not child or child["parent_id"] != category_id or child["type"] != kind:
            fail(422, "二级分类不属于所选一级分类")


def transaction_view(connection: sqlite3.Connection, item_id: str, include_deleted: bool = False) -> dict:
    item = get_row(connection, "transactions", item_id, include_deleted)
    item["tags"] = rows(connection, "SELECT t.* FROM tags t JOIN transaction_tags x ON x.tag_id=t.id WHERE x.transaction_id=? ORDER BY t.name", (item_id,))
    item["refunds"] = rows(connection, "SELECT * FROM refunds WHERE transaction_id=? ORDER BY refunded_on,created_at", (item_id,))
    active_refunds = [r for r in item["refunds"] if r["deleted_at"] is None]
    refunded = sum(r["amount_cents"] for r in active_refunds)
    item["refunded_cents"] = refunded
    item["net_amount_cents"] = item["amount_cents"] - refunded if item["type"] == "EXPENSE" else item["amount_cents"]
    item["refund_status"] = "NONE" if refunded == 0 else ("FULL" if refunded == item["amount_cents"] else "PARTIAL")
    return item


def template_view(connection: sqlite3.Connection, item_id: str) -> dict:
    item = get_row(connection, "templates", item_id, True)
    item["tag_ids"] = [r["tag_id"] for r in connection.execute("SELECT tag_id FROM template_tags WHERE template_id=?", (item_id,))]
    return item


def period_for(kind: str, anchor: date) -> tuple[date, date]:
    if kind == "week":
        start = anchor.fromordinal(anchor.toordinal() - anchor.weekday())
        return start, start.fromordinal(start.toordinal() + 6)
    if kind == "year":
        return date(anchor.year, 1, 1), date(anchor.year, 12, 31)
    last = calendar.monthrange(anchor.year, anchor.month)[1]
    return date(anchor.year, anchor.month, 1), date(anchor.year, anchor.month, last)


def report(connection: sqlite3.Connection, start: str, end: str, mode: str) -> dict[str, Any]:
    if start > end:
        fail(422, "开始日期不能晚于结束日期")
    if mode not in {"attribution", "cashflow"}:
        fail(422, "统计口径无效")
    start_date, end_date = date.fromisoformat(start), date.fromisoformat(end)
    days = (end_date - start_date).days + 1
    monthly_granularity = days > 62
    trend_key = (lambda value: value[:7]) if monthly_granularity else (lambda value: value)
    txs = rows(connection, """
        SELECT x.*, c.name category_name, c.color category_color
        FROM transactions x JOIN categories c ON c.id=x.category_id
        WHERE x.deleted_at IS NULL AND x.occurred_on BETWEEN ? AND ?
        ORDER BY x.occurred_on,x.created_at
    """, (start, end))
    refund_by_tx = defaultdict(int)
    all_refunds = rows(connection, "SELECT r.* FROM refunds r JOIN transactions x ON x.id=r.transaction_id WHERE r.deleted_at IS NULL AND x.deleted_at IS NULL")
    for refund in all_refunds:
        refund_by_tx[refund["transaction_id"]] += refund["amount_cents"]
    income = sum(x["amount_cents"] for x in txs if x["type"] == "INCOME")
    original_expense = sum(x["amount_cents"] for x in txs if x["type"] == "EXPENSE")
    if mode == "attribution":
        refund_total = sum(refund_by_tx[x["id"]] for x in txs if x["type"] == "EXPENSE")
        expense = original_expense - refund_total
        balance = income - expense
    else:
        refund_total = sum(r["amount_cents"] for r in all_refunds if start <= r["refunded_on"] <= end)
        expense = original_expense - refund_total
        balance = income + refund_total - original_expense
    previous_end = start_date - timedelta(days=1)
    previous_start = previous_end - timedelta(days=days - 1)
    previous_txs = rows(connection, "SELECT id,type,amount_cents FROM transactions WHERE deleted_at IS NULL AND occurred_on BETWEEN ? AND ?", (previous_start.isoformat(), previous_end.isoformat()))
    previous_income = sum(item["amount_cents"] for item in previous_txs if item["type"] == "INCOME")
    previous_original = sum(item["amount_cents"] for item in previous_txs if item["type"] == "EXPENSE")
    if mode == "attribution":
        previous_expense = previous_original - sum(refund_by_tx[item["id"]] for item in previous_txs if item["type"] == "EXPENSE")
    else:
        previous_refunds = sum(item["amount_cents"] for item in all_refunds if previous_start.isoformat() <= item["refunded_on"] <= previous_end.isoformat())
        previous_expense = previous_original - previous_refunds
    expense_change = None if previous_expense == 0 else round((expense - previous_expense) / abs(previous_expense), 4)
    category_map: dict[str, dict] = {}
    trend: dict[str, dict] = defaultdict(lambda: {"income_cents": 0, "expense_cents": 0, "refund_cents": 0})
    for item in txs:
        if item["type"] == "INCOME":
            trend[trend_key(item["occurred_on"])]["income_cents"] += item["amount_cents"]
            continue
        amount = item["amount_cents"] - refund_by_tx[item["id"]] if mode == "attribution" else item["amount_cents"]
        trend[trend_key(item["occurred_on"])]["expense_cents"] += amount
        entry = category_map.setdefault(item["category_id"], {
            "category_id": item["category_id"], "name": item["category_name"], "color": item["category_color"],
            "amount_cents": 0, "count": 0,
        })
        entry["amount_cents"] += amount
        entry["count"] += 1
    if mode == "cashflow":
        for refund in all_refunds:
            if start <= refund["refunded_on"] <= end:
                trend[trend_key(refund["refunded_on"])]["refund_cents"] += refund["amount_cents"]
    if monthly_granularity:
        cursor = start_date.replace(day=1)
        while cursor <= end_date:
            trend[cursor.strftime("%Y-%m")]
            cursor = (cursor.replace(day=28) + timedelta(days=4)).replace(day=1)
    else:
        cursor = start_date
        while cursor <= end_date:
            trend[cursor.isoformat()]
            cursor += timedelta(days=1)
    categories = sorted((item for item in category_map.values() if item["amount_cents"] > 0), key=lambda x: (-x["amount_cents"], x["category_id"]))
    for item in categories:
        item["ratio"] = round(item["amount_cents"] / (original_expense if mode == "cashflow" else expense), 4) if (original_expense if mode == "cashflow" else expense) else 0
    budget_rows = rows(connection, "SELECT * FROM budgets WHERE month=? AND is_active=1 ORDER BY scope,category_id", (start[:7],)) if start[:7] == end[:7] else []
    budget = None
    total_budget = next((b for b in budget_rows if b["scope"] == "TOTAL"), None)
    if total_budget:
        budget = {**total_budget, "spent_cents": max(expense if mode == "attribution" else original_expense, 0)}
        budget["remaining_cents"] = budget["amount_cents"] - budget["spent_cents"]
        budget["progress"] = round(budget["spent_cents"] / budget["amount_cents"], 4)
    top = categories[0] if categories else None
    summary = []
    if expense == 0:
        summary.append("本期暂无支出记录。")
    elif top:
        summary.append(f"本期{'净消费' if mode == 'attribution' else '原始支出'}为{expense / 100:,.2f}元，{top['name']}占比最高（{top['ratio'] * 100:.1f}%）。")
    if refund_total:
        summary.append(f"退款共{refund_total / 100:,.2f}元，退款不计入收入。")
    if previous_expense == 0 and expense > 0:
        summary.append("上个同长度周期无可比支出，本期为新增支出。")
    elif expense_change is not None:
        summary.append(f"较上个同长度周期{'增加' if expense_change > 0 else '减少' if expense_change < 0 else '持平'}{abs(expense_change) * 100:.1f}%。")
    if budget:
        summary.append(f"总预算{'超出' if budget['remaining_cents'] < 0 else '剩余'}{abs(budget['remaining_cents']) / 100:,.2f}元。")
    return {
        "range": {"start": start, "end": end, "days": days}, "mode": mode,
        "totals": {"income_cents": income, "expense_cents": expense, "original_expense_cents": original_expense,
                   "refund_cents": refund_total, "balance_cents": balance, "transaction_count": len(txs)},
        "categories": categories, "trend_granularity": "month" if monthly_granularity else "day",
        "trend": [{"date": key, **trend[key]} for key in sorted(trend)],
        "comparison": {"start": previous_start.isoformat(), "end": previous_end.isoformat(), "expense_cents": previous_expense,
                       "income_cents": previous_income, "expense_change": expense_change,
                       "status": "new" if previous_expense == 0 and expense > 0 else "no_comparison" if previous_expense == 0 else "comparable"},
        "budget": budget, "summary": summary,
    }


def export_backup(connection: sqlite3.Connection) -> dict:
    return {
        "schemaVersion": 1,
        "exportedAt": now_iso(),
        "data": {table: rows(connection, f"SELECT * FROM {table}") for table in TABLES},
    }


def validate_backup(payload: dict) -> dict:
    if payload.get("schemaVersion") != 1 or not isinstance(payload.get("data"), dict):
        fail(422, "不支持的备份版本或格式")
    data = payload["data"]
    for table in TABLES:
        if table not in data or not isinstance(data[table], list):
            fail(422, f"备份缺少 {table}")
    def ids(table: str) -> set[str]:
        values = [x.get("id") for x in data[table]]
        if any(not isinstance(value, str) or not value for value in values) or len(values) != len(set(values)):
            fail(422, f"备份的 {table} 包含空 ID 或重复 ID")
        return set(values)

    category_ids = ids("categories")
    payment_ids = ids("payment_methods")
    tag_ids = ids("tags")
    tx_ids = ids("transactions")
    ids("refunds"); ids("templates"); ids("budgets")
    category_by_id = {x["id"]: x for x in data["categories"]}
    for category in data["categories"]:
        parent_id = category.get("parent_id")
        if category.get("type") not in {"INCOME", "EXPENSE"} or (parent_id and parent_id not in category_ids):
            fail(422, "备份包含无效分类层级")
        if parent_id and category_by_id[parent_id].get("parent_id") is not None:
            fail(422, "分类层级不能超过两级")
    request_ids: set[str] = set()
    for tx in data["transactions"]:
        if not isinstance(tx.get("amount_cents"), int) or tx["amount_cents"] <= 0:
            fail(422, "备份包含非法账单金额")
        category = category_by_id.get(tx.get("category_id"))
        subcategory = category_by_id.get(tx.get("subcategory_id")) if tx.get("subcategory_id") else None
        if not category or category.get("parent_id") is not None or category.get("type") != tx.get("type"):
            fail(422, "备份包含无效账单分类")
        if subcategory and (subcategory.get("parent_id") != category["id"] or subcategory.get("type") != tx.get("type")):
            fail(422, "备份包含无效账单子分类")
        if tx.get("payment_method_id") and tx["payment_method_id"] not in payment_ids:
            fail(422, "备份包含无效账单支付方式")
        if not tx.get("request_id") or tx["request_id"] in request_ids:
            fail(422, "备份包含重复 request_id")
        request_ids.add(tx["request_id"])
    refund_sum = defaultdict(int)
    tx_amounts = {x["id"]: x["amount_cents"] for x in data["transactions"]}
    for refund in data["refunds"]:
        if refund.get("transaction_id") not in tx_ids or not isinstance(refund.get("amount_cents"), int) or refund["amount_cents"] <= 0:
            fail(422, "备份包含孤儿退款或非法退款金额")
        if refund.get("deleted_at") is None:
            refund_sum[refund["transaction_id"]] += refund["amount_cents"]
        tx = next(x for x in data["transactions"] if x["id"] == refund["transaction_id"])
        if tx.get("type") != "EXPENSE" or refund.get("refunded_on", "") < tx.get("occurred_on", ""):
            fail(422, "备份包含日期或类型无效的退款")
        if refund.get("payment_method_id") and refund["payment_method_id"] not in payment_ids:
            fail(422, "备份包含无效退款支付方式")
        if not refund.get("request_id") or refund["request_id"] in request_ids:
            fail(422, "备份包含重复 request_id")
        request_ids.add(refund["request_id"])
    if any(amount > tx_amounts[tx_id] for tx_id, amount in refund_sum.items()):
        fail(422, "备份包含超额退款")
    for link in data["transaction_tags"]:
        if link.get("transaction_id") not in tx_ids or link.get("tag_id") not in tag_ids:
            fail(422, "备份包含无效账单标签关联")
    template_ids = {x["id"] for x in data["templates"]}
    for template in data["templates"]:
        if template.get("category_id") not in category_ids or (template.get("payment_method_id") and template["payment_method_id"] not in payment_ids):
            fail(422, "备份包含无效模板引用")
    for link in data["template_tags"]:
        if link.get("template_id") not in template_ids or link.get("tag_id") not in tag_ids:
            fail(422, "备份包含无效模板标签关联")
    return {table: len(data[table]) for table in TABLES}


def _order_categories(items: list[dict]) -> list[dict]:
    inserted: set[str] = set()
    ordered: list[dict] = []
    deferred: list[dict] = []
    for item in items:
        parent_id = item.get("parent_id")
        if not parent_id or parent_id in inserted:
            ordered.append(item)
            inserted.add(item["id"])
        else:
            deferred.append(item)
    return ordered + deferred


def import_backup(connection: sqlite3.Connection, payload: dict) -> None:
    validate_backup(payload)
    data = payload["data"]
    for table in reversed(TABLES):
        connection.execute(f"DELETE FROM {table}")
    for table in TABLES:
        items = _order_categories(data[table]) if table == "categories" else data[table]
        for item in items:
            columns = list(item.keys())
            placeholders = ",".join("?" for _ in columns)
            connection.execute(f"INSERT INTO {table}({','.join(columns)}) VALUES({placeholders})", tuple(item[c] for c in columns))


def csv_export(connection: sqlite3.Connection) -> str:
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["record_type", "transaction_id", "refund_id", "date", "type", "category", "payment", "amount_yuan", "tags", "note"])
    txs = rows(connection, """
        SELECT x.*,c.name category_name,p.name payment_name FROM transactions x
        JOIN categories c ON c.id=x.category_id LEFT JOIN payment_methods p ON p.id=x.payment_method_id
        WHERE x.deleted_at IS NULL ORDER BY x.occurred_on,x.created_at
    """)
    for tx in txs:
        tag_names = [r[0] for r in connection.execute("SELECT t.name FROM tags t JOIN transaction_tags x ON x.tag_id=t.id WHERE x.transaction_id=?", (tx["id"],))]
        safe = lambda value: "'" + value if isinstance(value, str) and value[:1] in "=+-@" else value
        writer.writerow(["TRANSACTION", tx["id"], "", tx["occurred_on"], tx["type"], safe(tx["category_name"]), safe(tx["payment_name"] or ""), f"{tx['amount_cents']/100:.2f}", safe(",".join(tag_names)), safe(tx["note"])])
        for refund in rows(connection, "SELECT r.*,p.name payment_name FROM refunds r LEFT JOIN payment_methods p ON p.id=r.payment_method_id WHERE r.transaction_id=? AND r.deleted_at IS NULL ORDER BY r.refunded_on", (tx["id"],)):
            writer.writerow(["REFUND", tx["id"], refund["id"], refund["refunded_on"], "REFUND", safe(tx["category_name"]), safe(refund["payment_name"] or ""), f"{refund['amount_cents']/100:.2f}", "", safe(refund["note"])])
    return "\ufeff" + output.getvalue()


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4()}"
