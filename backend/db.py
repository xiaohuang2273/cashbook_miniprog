from __future__ import annotations

import json
import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = Path(os.getenv("CASHBOOK_DB_PATH", BASE_DIR / "data" / "cashbook.db"))


def connect(path: Path | str | None = None) -> sqlite3.Connection:
    target = str(path or DB_PATH)
    if target != ":memory:":
        Path(target).parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(target, timeout=15, isolation_level=None, check_same_thread=False)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys=ON")
    connection.execute("PRAGMA journal_mode=WAL")
    connection.execute("PRAGMA busy_timeout=15000")
    return connection


@contextmanager
def transaction(connection: sqlite3.Connection, immediate: bool = False) -> Iterator[sqlite3.Connection]:
    connection.execute("BEGIN IMMEDIATE" if immediate else "BEGIN")
    try:
        yield connection
    except Exception:
        connection.rollback()
        raise
    else:
        connection.commit()


ROOT_CATEGORIES = [
    ("expense-food", "EXPENSE", "餐饮", "coffee", "#FFB74D"),
    ("expense-shopping", "EXPENSE", "购物", "shopping-bag", "#FF8DA1"),
    ("expense-transport", "EXPENSE", "交通", "bus", "#52BFFF"),
    ("expense-home", "EXPENSE", "居住", "house", "#A8D94F"),
    ("expense-fun", "EXPENSE", "娱乐", "gamepad", "#B79CED"),
    ("expense-study", "EXPENSE", "学习", "book-open", "#66D2C8"),
    ("expense-health", "EXPENSE", "健康", "heart-pulse", "#FF786B"),
    ("expense-gift", "EXPENSE", "人情", "gift", "#FFCA28"),
    ("expense-subscription", "EXPENSE", "订阅", "repeat", "#7AB8FF"),
    ("expense-other", "EXPENSE", "其他", "more-horizontal", "#D9CDBF"),
    ("income-salary", "INCOME", "工资", "wallet", "#A8D94F"),
    ("income-parttime", "INCOME", "兼职", "briefcase", "#52BFFF"),
    ("income-gift", "INCOME", "礼金", "gift", "#FF8DA1"),
    ("income-other", "INCOME", "其他", "more-horizontal", "#D9CDBF"),
]

CHILDREN = {
    "expense-food": ["早餐", "午餐", "晚餐", "外卖", "零食饮品"],
    "expense-shopping": ["服饰", "日用品", "数码", "美妆"],
    "expense-transport": ["地铁", "公交", "打车", "火车", "机票"],
    "expense-home": ["水电", "房租", "宽带"],
    "expense-fun": ["游戏", "电影", "聚会", "旅行"],
    "expense-study": ["书籍", "课程", "工具"],
    "expense-health": ["就医", "药品", "运动"],
    "expense-gift": ["红包", "礼物", "请客"],
    "expense-subscription": ["软件", "影视", "云服务"],
    "income-salary": ["基本工资", "奖金", "补贴"],
}


def init_db(path: Path | str | None = None) -> None:
    connection = connect(path)
    try:
        connection.executescript((BASE_DIR / "schema.sql").read_text(encoding="utf-8"))
        with transaction(connection):
            connection.execute("INSERT OR IGNORE INTO settings(key,value) VALUES('schema_version','1')")
            connection.execute("INSERT OR IGNORE INTO settings(key,value) VALUES('timezone','\"Asia/Shanghai\"')")
            for order, (cid, kind, name, icon, color) in enumerate(ROOT_CATEGORIES):
                connection.execute(
                    "INSERT OR IGNORE INTO categories(id,type,parent_id,name,icon,color,sort_order,is_active) VALUES(?,?,NULL,?,?,?,?,1)",
                    (cid, kind, name, icon, color, order),
                )
                for child_order, child_name in enumerate(CHILDREN.get(cid, [])):
                    child_id = f"{cid}-{child_order + 1}"
                    connection.execute(
                        "INSERT OR IGNORE INTO categories(id,type,parent_id,name,icon,color,sort_order,is_active) VALUES(?,?,?,?,?,?,?,1)",
                        (child_id, kind, cid, child_name, icon, color, child_order),
                    )
            for order, name in enumerate(["微信", "支付宝", "银行卡", "现金", "其他", "未指定"]):
                connection.execute(
                    "INSERT OR IGNORE INTO payment_methods(id,name,sort_order,is_active) VALUES(?,?,?,1)",
                    (f"payment-{order + 1}", name, order),
                )
    finally:
        connection.close()


def rows(connection: sqlite3.Connection, sql: str, params: tuple = ()) -> list[dict]:
    return [dict(row) for row in connection.execute(sql, params).fetchall()]


def setting(connection: sqlite3.Connection, key: str, default=None):
    row = connection.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
    return json.loads(row[0]) if row else default
