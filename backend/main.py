from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import sqlite3
import time
from contextlib import asynccontextmanager
from datetime import date
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware

from db import connect, init_db, rows, transaction
from models import (
    BudgetInput, CategoryInput, DevLoginInput, ImportInput, LoginInput, NamedInput,
    PaymentInput, PurgeTransactionsInput, RefundInput, RefundUpdate, TemplateInput,
    TransactionInput, TransactionUpdate,
)
from services import (
    as_date, csv_export, export_backup, fail, get_row, import_backup, new_id, now_iso, report,
    template_view, transaction_view, validate_backup, validate_category, validate_date_not_future,
    validate_payment, validate_tags,
)

APP_ENV = os.getenv("CASHBOOK_ENV", "development")
AUTH_DISABLED = os.getenv("CASHBOOK_AUTH_DISABLED", "0") == "1"
TOKEN_SECRET = os.getenv("CASHBOOK_TOKEN_SECRET", "local-development-secret-change-me")
ALLOWED_OPENID = os.getenv("CASHBOOK_ALLOWED_OPENID", "local-owner")
WECHAT_APP_ID = os.getenv("WECHAT_APP_ID", "")
WECHAT_APP_SECRET = os.getenv("WECHAT_APP_SECRET", "")


@asynccontextmanager
async def lifespan(_: FastAPI):
    if APP_ENV == "production" and TOKEN_SECRET == "local-development-secret-change-me":
        raise RuntimeError("生产环境必须配置 CASHBOOK_TOKEN_SECRET")
    if APP_ENV == "production" and (not ALLOWED_OPENID or ALLOWED_OPENID == "local-owner"):
        raise RuntimeError("生产环境必须配置 CASHBOOK_ALLOWED_OPENID")
    init_db()
    yield


app = FastAPI(title="Cashbook API", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin for origin in os.getenv("CASHBOOK_CORS_ORIGINS", "http://localhost:8000").split(",") if origin],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


def db():
    connection = connect()
    try:
        yield connection
    finally:
        connection.close()


DB = Annotated[sqlite3.Connection, Depends(db)]


def make_token(openid: str) -> str:
    payload = {"sub": openid, "exp": int(time.time()) + 30 * 24 * 3600}
    encoded = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode()).decode().rstrip("=")
    signature = hmac.new(TOKEN_SECRET.encode(), encoded.encode(), hashlib.sha256).hexdigest()
    return f"{encoded}.{signature}"


def require_owner(authorization: Annotated[str | None, Header()] = None) -> str:
    if AUTH_DISABLED and APP_ENV != "production":
        return ALLOWED_OPENID
    if not authorization or not authorization.startswith("Bearer "):
        fail(401, "需要登录")
    token = authorization[7:]
    try:
        encoded, signature = token.split(".", 1)
        expected = hmac.new(TOKEN_SECRET.encode(), encoded.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(signature, expected):
            raise ValueError
        padded = encoded + "=" * (-len(encoded) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded))
        if payload.get("exp", 0) < time.time() or payload.get("sub") != ALLOWED_OPENID:
            raise ValueError
        return payload["sub"]
    except Exception:
        fail(401, "登录已失效")


@app.get("/healthz")
def healthz(connection: DB):
    connection.execute("SELECT 1")
    return {"status": "ok", "version": app.version}


@app.post("/api/auth/login")
async def login(body: LoginInput):
    if not WECHAT_APP_ID or not WECHAT_APP_SECRET:
        fail(503, "服务器尚未配置微信登录")
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.get("https://api.weixin.qq.com/sns/jscode2session", params={
            "appid": WECHAT_APP_ID, "secret": WECHAT_APP_SECRET, "js_code": body.code, "grant_type": "authorization_code",
        })
    result = response.json()
    openid = result.get("openid")
    if not openid:
        fail(401, "微信登录失败")
    if openid != ALLOWED_OPENID:
        fail(403, "此账号无权访问账本")
    return {"access_token": make_token(openid), "token_type": "bearer"}


@app.post("/api/auth/dev-login")
def dev_login(body: DevLoginInput):
    if APP_ENV == "production":
        fail(404, "接口不存在")
    if body.openid != ALLOWED_OPENID:
        fail(403, "此账号无权访问账本")
    return {"access_token": make_token(body.openid), "token_type": "bearer"}


api = APIRouter(prefix="/api", dependencies=[Depends(require_owner)])


@api.get("/bootstrap")
def bootstrap(connection: DB):
    categories = rows(connection, "SELECT * FROM categories ORDER BY type, parent_id IS NOT NULL, sort_order,name")
    return {
        "categories": categories,
        "payment_methods": rows(connection, "SELECT * FROM payment_methods ORDER BY sort_order,name"),
        "tags": rows(connection, "SELECT * FROM tags ORDER BY name"),
        "templates": [template_view(connection, row["id"]) for row in rows(connection, "SELECT id FROM templates ORDER BY sort_order,name")],
    }


@api.get("/transactions")
def list_transactions(
    connection: DB, start: str | None = None, end: str | None = None, type: str | None = None,
    category_id: str | None = None, payment_method_id: str | None = None, tag_id: str | None = None,
    search: str | None = None, refund_status: str | None = None, include_deleted: bool = False,
    only_deleted: bool = False,
    sort: str = Query("date_desc", pattern="^(date_desc|date_asc|amount_desc|amount_asc)$"),
    limit: int = Query(200, ge=1, le=1000), offset: int = Query(0, ge=0),
):
    if only_deleted:
        clauses = ["x.deleted_at IS NOT NULL"]
    else:
        clauses = ["1=1"] if include_deleted else ["x.deleted_at IS NULL"]
    params: list = []
    for column, value, operator in [("x.occurred_on", start, ">="), ("x.occurred_on", end, "<="), ("x.type", type, "="), ("x.category_id", category_id, "="), ("x.payment_method_id", payment_method_id, "=")]:
        if value:
            clauses.append(f"{column}{operator}?")
            params.append(value)
    if tag_id:
        clauses.append("EXISTS(SELECT 1 FROM transaction_tags xt WHERE xt.transaction_id=x.id AND xt.tag_id=?)")
        params.append(tag_id)
    if search:
        clauses.append("(x.note LIKE ? OR c.name LIKE ?)")
        params += [f"%{search}%", f"%{search}%"]
    order = {"date_desc": "x.occurred_on DESC,x.created_at DESC", "date_asc": "x.occurred_on,x.created_at", "amount_desc": "x.amount_cents DESC", "amount_asc": "x.amount_cents"}[sort]
    ids = rows(connection, f"SELECT x.id FROM transactions x JOIN categories c ON c.id=x.category_id WHERE {' AND '.join(clauses)} ORDER BY {order} LIMIT ? OFFSET ?", tuple(params + [limit, offset]))
    result = [transaction_view(connection, item["id"], include_deleted or only_deleted) for item in ids]
    if refund_status:
        result = [item for item in result if item["refund_status"] == refund_status]
    return {"items": result, "count": len(result)}


@api.post("/transactions", status_code=201)
def create_transaction(body: TransactionInput, connection: DB):
    occurred_on = validate_date_not_future(body.occurred_on)
    with transaction(connection, immediate=True):
        existing = connection.execute("SELECT id FROM transactions WHERE request_id=?", (body.request_id,)).fetchone()
        if existing:
            return transaction_view(connection, existing["id"], True)
        validate_category(connection, body.type, body.category_id, body.subcategory_id)
        validate_payment(connection, body.payment_method_id)
        validate_tags(connection, body.tag_ids)
        item_id, timestamp = new_id("tx"), now_iso()
        connection.execute("""
            INSERT INTO transactions(id,type,amount_cents,category_id,subcategory_id,occurred_on,payment_method_id,note,created_at,updated_at,request_id)
            VALUES(?,?,?,?,?,?,?,?,?,?,?)
        """, (item_id, body.type, body.amount_cents, body.category_id, body.subcategory_id, occurred_on, body.payment_method_id, body.note.strip(), timestamp, timestamp, body.request_id))
        connection.executemany("INSERT INTO transaction_tags(transaction_id,tag_id) VALUES(?,?)", [(item_id, tag_id) for tag_id in body.tag_ids])
    return transaction_view(connection, item_id)


@api.post("/transactions/purge")
def purge_transactions(body: PurgeTransactionsInput, connection: DB):
    if not body.all and not body.ids:
        fail(422, "请选择要彻底删除的回收站账单")
    with transaction(connection, immediate=True):
        if body.all:
            target_ids = [
                row["id"]
                for row in connection.execute("SELECT id FROM transactions WHERE deleted_at IS NOT NULL").fetchall()
            ]
        else:
            unique_ids = list(dict.fromkeys(body.ids))
            placeholders = ",".join("?" for _ in unique_ids)
            target_ids = [
                row["id"]
                for row in connection.execute(
                    f"SELECT id FROM transactions WHERE deleted_at IS NOT NULL AND id IN ({placeholders})",
                    tuple(unique_ids),
                ).fetchall()
            ]
        if target_ids:
            placeholders = ",".join("?" for _ in target_ids)
            connection.execute(f"DELETE FROM refunds WHERE transaction_id IN ({placeholders})", tuple(target_ids))
            connection.execute(f"DELETE FROM transactions WHERE id IN ({placeholders})", tuple(target_ids))
    return {"ok": True, "deleted_count": len(target_ids)}


@api.get("/transactions/{item_id}")
def get_transaction(item_id: str, connection: DB, include_deleted: bool = False):
    return transaction_view(connection, item_id, include_deleted)


@api.put("/transactions/{item_id}")
def update_transaction(item_id: str, body: TransactionUpdate, connection: DB):
    patch = body.model_dump(exclude_unset=True)
    with transaction(connection, immediate=True):
        current = get_row(connection, "transactions", item_id)
        merged = {**current, **patch}
        if "occurred_on" in merged:
            merged["occurred_on"] = validate_date_not_future(merged["occurred_on"])
        validate_category(connection, merged["type"], merged["category_id"], merged.get("subcategory_id"))
        validate_payment(connection, merged.get("payment_method_id"))
        refunded = connection.execute("SELECT COALESCE(SUM(amount_cents),0) FROM refunds WHERE transaction_id=? AND deleted_at IS NULL", (item_id,)).fetchone()[0]
        last_refund = connection.execute("SELECT MAX(refunded_on) FROM refunds WHERE transaction_id=? AND deleted_at IS NULL", (item_id,)).fetchone()[0]
        if refunded and (merged["type"] != "EXPENSE" or merged["amount_cents"] < refunded):
            fail(409, "账单类型或金额与已有退款冲突")
        if last_refund and merged["occurred_on"] > last_refund:
            fail(409, "账单日期不能晚于退款日期")
        fields = [key for key in patch if key != "tag_ids"]
        if fields:
            values = [as_date(patch[key]) if key == "occurred_on" else patch[key] for key in fields]
            connection.execute(f"UPDATE transactions SET {','.join(f'{key}=?' for key in fields)},updated_at=? WHERE id=?", tuple(values + [now_iso(), item_id]))
        if "tag_ids" in patch:
            validate_tags(connection, patch["tag_ids"] or [])
            connection.execute("DELETE FROM transaction_tags WHERE transaction_id=?", (item_id,))
            connection.executemany("INSERT INTO transaction_tags(transaction_id,tag_id) VALUES(?,?)", [(item_id, tag_id) for tag_id in (patch["tag_ids"] or [])])
    return transaction_view(connection, item_id)


@api.delete("/transactions/{item_id}")
def delete_transaction(item_id: str, connection: DB):
    get_row(connection, "transactions", item_id)
    connection.execute("UPDATE transactions SET deleted_at=?,updated_at=? WHERE id=?", (now_iso(), now_iso(), item_id))
    return {"ok": True}


@api.post("/transactions/{item_id}/restore")
def restore_transaction(item_id: str, connection: DB):
    item = get_row(connection, "transactions", item_id, True)
    if item["deleted_at"] is None:
        return transaction_view(connection, item_id, True)
    connection.execute("UPDATE transactions SET deleted_at=NULL,updated_at=? WHERE id=?", (now_iso(), item_id))
    return transaction_view(connection, item_id)


@api.post("/transactions/{item_id}/refunds", status_code=201)
def create_refund(item_id: str, body: RefundInput, connection: DB):
    refunded_on = validate_date_not_future(body.refunded_on)
    with transaction(connection, immediate=True):
        existing = connection.execute("SELECT id FROM refunds WHERE request_id=?", (body.request_id,)).fetchone()
        if existing:
            return get_row(connection, "refunds", existing["id"], True)
        item = get_row(connection, "transactions", item_id)
        if item["type"] != "EXPENSE":
            fail(422, "收入不能退款")
        if refunded_on < item["occurred_on"]:
            fail(422, "退款日期不能早于消费日期")
        validate_payment(connection, body.payment_method_id)
        refunded = connection.execute("SELECT COALESCE(SUM(amount_cents),0) FROM refunds WHERE transaction_id=? AND deleted_at IS NULL", (item_id,)).fetchone()[0]
        if refunded + body.amount_cents > item["amount_cents"]:
            fail(409, "退款累计金额不能超过原支出")
        refund_id, timestamp = new_id("refund"), now_iso()
        connection.execute("INSERT INTO refunds(id,transaction_id,amount_cents,refunded_on,payment_method_id,note,created_at,updated_at,request_id) VALUES(?,?,?,?,?,?,?,?,?)",
                           (refund_id, item_id, body.amount_cents, refunded_on, body.payment_method_id, body.note.strip(), timestamp, timestamp, body.request_id))
    return get_row(connection, "refunds", refund_id)


@api.put("/refunds/{refund_id}")
def update_refund(refund_id: str, body: RefundUpdate, connection: DB):
    patch = body.model_dump(exclude_unset=True)
    with transaction(connection, immediate=True):
        current = get_row(connection, "refunds", refund_id)
        item = get_row(connection, "transactions", current["transaction_id"])
        merged = {**current, **patch}
        merged["refunded_on"] = validate_date_not_future(merged["refunded_on"])
        if merged["refunded_on"] < item["occurred_on"]:
            fail(422, "退款日期不能早于消费日期")
        validate_payment(connection, merged.get("payment_method_id"))
        others = connection.execute("SELECT COALESCE(SUM(amount_cents),0) FROM refunds WHERE transaction_id=? AND id<>? AND deleted_at IS NULL", (item["id"], refund_id)).fetchone()[0]
        if others + merged["amount_cents"] > item["amount_cents"]:
            fail(409, "退款累计金额不能超过原支出")
        fields = list(patch)
        if fields:
            values = [as_date(patch[key]) if key == "refunded_on" else patch[key] for key in fields]
            connection.execute(f"UPDATE refunds SET {','.join(f'{key}=?' for key in fields)},updated_at=? WHERE id=?", tuple(values + [now_iso(), refund_id]))
    return get_row(connection, "refunds", refund_id)


@api.delete("/refunds/{refund_id}")
def delete_refund(refund_id: str, connection: DB):
    get_row(connection, "refunds", refund_id)
    connection.execute("UPDATE refunds SET deleted_at=?,updated_at=? WHERE id=?", (now_iso(), now_iso(), refund_id))
    return {"ok": True}


@api.post("/refunds/{refund_id}/restore")
def restore_refund(refund_id: str, connection: DB):
    with transaction(connection, immediate=True):
        refund = get_row(connection, "refunds", refund_id, True)
        item = get_row(connection, "transactions", refund["transaction_id"])
        active = connection.execute("SELECT COALESCE(SUM(amount_cents),0) FROM refunds WHERE transaction_id=? AND id<>? AND deleted_at IS NULL", (item["id"], refund_id)).fetchone()[0]
        if active + refund["amount_cents"] > item["amount_cents"]:
            fail(409, "恢复后将产生超额退款")
        connection.execute("UPDATE refunds SET deleted_at=NULL,updated_at=? WHERE id=?", (now_iso(), refund_id))
    return get_row(connection, "refunds", refund_id)


@api.get("/reports")
def get_report(connection: DB, start: str, end: str, mode: str = "attribution"):
    try:
        date.fromisoformat(start); date.fromisoformat(end)
    except ValueError:
        fail(422, "日期格式应为 YYYY-MM-DD")
    return report(connection, start, end, mode)


@api.get("/categories")
def list_categories(connection: DB):
    return rows(connection, "SELECT * FROM categories ORDER BY type,parent_id IS NOT NULL,sort_order,name")


@api.post("/categories", status_code=201)
def create_category(body: CategoryInput, connection: DB):
    if body.parent_id:
        parent = get_row(connection, "categories", body.parent_id, True)
        if parent["parent_id"] is not None or parent["type"] != body.type:
            fail(422, "分类仅支持两级且父级类型必须一致")
    item_id = new_id("category")
    try:
        connection.execute("INSERT INTO categories(id,type,parent_id,name,icon,color,sort_order,is_active) VALUES(?,?,?,?,?,?,?,?)",
                           (item_id, body.type, body.parent_id, body.name.strip(), body.icon, body.color, body.sort_order, int(body.is_active)))
    except sqlite3.IntegrityError:
        fail(409, "同级分类名称已存在")
    return get_row(connection, "categories", item_id, True)


@api.put("/categories/{item_id}")
def update_category(item_id: str, body: CategoryInput, connection: DB):
    get_row(connection, "categories", item_id, True)
    try:
        connection.execute("UPDATE categories SET name=?,icon=?,color=?,sort_order=?,is_active=? WHERE id=?",
                           (body.name.strip(), body.icon, body.color, body.sort_order, int(body.is_active), item_id))
    except sqlite3.IntegrityError:
        fail(409, "同级分类名称已存在")
    return get_row(connection, "categories", item_id, True)


@api.get("/tags")
def list_tags(connection: DB):
    return rows(connection, "SELECT * FROM tags ORDER BY name")


@api.post("/tags", status_code=201)
def create_tag(body: NamedInput, connection: DB):
    item_id = new_id("tag")
    try:
        connection.execute("INSERT INTO tags(id,name,color,is_active) VALUES(?,?,?,?)", (item_id, body.name.strip(), body.color, int(body.is_active)))
    except sqlite3.IntegrityError:
        fail(409, "标签名称已存在")
    return get_row(connection, "tags", item_id, True)


@api.put("/tags/{item_id}")
def update_tag(item_id: str, body: NamedInput, connection: DB):
    get_row(connection, "tags", item_id, True)
    try:
        connection.execute("UPDATE tags SET name=?,color=?,is_active=? WHERE id=?", (body.name.strip(), body.color, int(body.is_active), item_id))
    except sqlite3.IntegrityError:
        fail(409, "标签名称已存在")
    return get_row(connection, "tags", item_id, True)


@api.get("/payment-methods")
def list_payments(connection: DB):
    return rows(connection, "SELECT * FROM payment_methods ORDER BY sort_order,name")


@api.post("/payment-methods", status_code=201)
def create_payment(body: PaymentInput, connection: DB):
    item_id = new_id("payment")
    try:
        connection.execute("INSERT INTO payment_methods(id,name,sort_order,is_active) VALUES(?,?,?,?)", (item_id, body.name.strip(), body.sort_order, int(body.is_active)))
    except sqlite3.IntegrityError:
        fail(409, "支付方式名称已存在")
    return get_row(connection, "payment_methods", item_id, True)


@api.put("/payment-methods/{item_id}")
def update_payment(item_id: str, body: PaymentInput, connection: DB):
    get_row(connection, "payment_methods", item_id, True)
    try:
        connection.execute("UPDATE payment_methods SET name=?,sort_order=?,is_active=? WHERE id=?",
                           (body.name.strip(), body.sort_order, int(body.is_active), item_id))
    except sqlite3.IntegrityError:
        fail(409, "支付方式名称已存在")
    return get_row(connection, "payment_methods", item_id, True)


@api.get("/templates")
def list_templates(connection: DB):
    return [template_view(connection, row["id"]) for row in rows(connection, "SELECT id FROM templates ORDER BY sort_order,name")]


@api.post("/templates", status_code=201)
def create_template(body: TemplateInput, connection: DB):
    validate_category(connection, body.type, body.category_id, body.subcategory_id)
    validate_payment(connection, body.payment_method_id); validate_tags(connection, body.tag_ids)
    item_id = new_id("template")
    with transaction(connection):
        connection.execute("INSERT INTO templates(id,name,type,amount_cents,category_id,subcategory_id,payment_method_id,note,sort_order,is_active) VALUES(?,?,?,?,?,?,?,?,?,?)",
                           (item_id, body.name.strip(), body.type, body.amount_cents, body.category_id, body.subcategory_id, body.payment_method_id, body.note.strip(), body.sort_order, int(body.is_active)))
        connection.executemany("INSERT INTO template_tags(template_id,tag_id) VALUES(?,?)", [(item_id, tag_id) for tag_id in body.tag_ids])
    return template_view(connection, item_id)


@api.put("/templates/{item_id}")
def update_template(item_id: str, body: TemplateInput, connection: DB):
    get_row(connection, "templates", item_id, True)
    validate_category(connection, body.type, body.category_id, body.subcategory_id)
    validate_payment(connection, body.payment_method_id); validate_tags(connection, body.tag_ids)
    with transaction(connection):
        connection.execute("UPDATE templates SET name=?,type=?,amount_cents=?,category_id=?,subcategory_id=?,payment_method_id=?,note=?,sort_order=?,is_active=? WHERE id=?",
                           (body.name.strip(), body.type, body.amount_cents, body.category_id, body.subcategory_id, body.payment_method_id, body.note.strip(), body.sort_order, int(body.is_active), item_id))
        connection.execute("DELETE FROM template_tags WHERE template_id=?", (item_id,))
        connection.executemany("INSERT INTO template_tags(template_id,tag_id) VALUES(?,?)", [(item_id, tag_id) for tag_id in body.tag_ids])
    return template_view(connection, item_id)


@api.delete("/templates/{item_id}")
def delete_template(item_id: str, connection: DB):
    get_row(connection, "templates", item_id, True)
    connection.execute("UPDATE templates SET is_active=0 WHERE id=?", (item_id,))
    return {"ok": True}


@api.get("/budgets")
def list_budgets(connection: DB, month: str):
    return rows(connection, "SELECT * FROM budgets WHERE month=? ORDER BY scope,category_id", (month,))


@api.put("/budgets")
def set_budget(body: BudgetInput, connection: DB):
    if body.scope == "TOTAL" and body.category_id is not None:
        fail(422, "总预算不能指定分类")
    if body.scope == "CATEGORY":
        if not body.category_id:
            fail(422, "分类预算必须指定分类")
        validate_category(connection, "EXPENSE", body.category_id, None)
    existing = connection.execute("SELECT id FROM budgets WHERE month=? AND scope=? AND category_id IS ?", (body.month, body.scope, body.category_id)).fetchone()
    if existing:
        connection.execute("UPDATE budgets SET amount_cents=?,is_active=? WHERE id=?", (body.amount_cents, int(body.is_active), existing["id"]))
        item_id = existing["id"]
    else:
        item_id = new_id("budget")
        connection.execute("INSERT INTO budgets(id,month,scope,category_id,amount_cents,is_active) VALUES(?,?,?,?,?,?)",
                           (item_id, body.month, body.scope, body.category_id, body.amount_cents, int(body.is_active)))
    return get_row(connection, "budgets", item_id, True)


@api.get("/data/export/json")
def export_json(connection: DB):
    return export_backup(connection)


@api.get("/data/export/csv")
def export_csv(connection: DB):
    return Response(csv_export(connection), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": "attachment; filename=cashbook.csv"})


@api.post("/data/import/preview")
def preview_import(body: ImportInput):
    return {"valid": True, "counts": validate_backup(body.payload)}


@api.post("/data/import")
def do_import(body: ImportInput, connection: DB):
    if not body.confirm:
        fail(422, "必须明确确认覆盖")
    validate_backup(body.payload)
    with transaction(connection, immediate=True):
        import_backup(connection, body.payload)
    return {"ok": True, "counts": {table: len(items) for table, items in body.payload["data"].items()}}


app.include_router(api)
