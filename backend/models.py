from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

RecordType = Literal["INCOME", "EXPENSE"]


class TransactionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: RecordType
    amount_cents: int = Field(gt=0, le=9_999_999_999)
    category_id: str
    subcategory_id: str | None = None
    occurred_on: date
    payment_method_id: str | None = None
    note: str = Field(default="", max_length=500)
    tag_ids: list[str] = Field(default_factory=list, max_length=20)
    request_id: str = Field(min_length=8, max_length=100)

    @field_validator("tag_ids")
    @classmethod
    def unique_tags(cls, value: list[str]) -> list[str]:
        if len(set(value)) != len(value):
            raise ValueError("标签不能重复")
        return value


class TransactionUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: RecordType | None = None
    amount_cents: int | None = Field(default=None, gt=0, le=9_999_999_999)
    category_id: str | None = None
    subcategory_id: str | None = None
    occurred_on: date | None = None
    payment_method_id: str | None = None
    note: str | None = Field(default=None, max_length=500)
    tag_ids: list[str] | None = Field(default=None, max_length=20)


class RefundInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    amount_cents: int = Field(gt=0, le=9_999_999_999)
    refunded_on: date
    payment_method_id: str | None = None
    note: str = Field(default="", max_length=500)
    request_id: str = Field(min_length=8, max_length=100)


class RefundUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    amount_cents: int | None = Field(default=None, gt=0, le=9_999_999_999)
    refunded_on: date | None = None
    payment_method_id: str | None = None
    note: str | None = Field(default=None, max_length=500)


class NamedInput(BaseModel):
    name: str = Field(min_length=1, max_length=30)
    color: str = Field(default="#A8D94F", pattern=r"^#[0-9A-Fa-f]{6}$")
    is_active: bool = True


class CategoryInput(NamedInput):
    type: RecordType
    parent_id: str | None = None
    icon: str = Field(default="more-horizontal", max_length=40)
    sort_order: int = 0


class PaymentInput(BaseModel):
    name: str = Field(min_length=1, max_length=30)
    sort_order: int = 0
    is_active: bool = True


class TemplateInput(BaseModel):
    name: str = Field(min_length=1, max_length=30)
    type: RecordType
    amount_cents: int | None = Field(default=None, gt=0, le=9_999_999_999)
    category_id: str
    subcategory_id: str | None = None
    payment_method_id: str | None = None
    note: str = Field(default="", max_length=500)
    tag_ids: list[str] = Field(default_factory=list)
    sort_order: int = 0
    is_active: bool = True


class BudgetInput(BaseModel):
    month: str = Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    scope: Literal["TOTAL", "CATEGORY"]
    category_id: str | None = None
    amount_cents: int = Field(gt=0, le=9_999_999_999)
    is_active: bool = True


class LoginInput(BaseModel):
    code: str = Field(min_length=1, max_length=200)


class DevLoginInput(BaseModel):
    openid: str = Field(min_length=1, max_length=100)


class ImportInput(BaseModel):
    confirm: bool = False
    payload: dict


class PurgeTransactionsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ids: list[str] = Field(default_factory=list, max_length=1000)
    all: bool = False
