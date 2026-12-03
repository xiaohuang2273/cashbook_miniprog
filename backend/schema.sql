PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK(type IN ('INCOME','EXPENSE')),
  parent_id TEXT REFERENCES categories(id),
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'more-horizontal',
  color TEXT NOT NULL DEFAULT '#FFD84D',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  CHECK(parent_id IS NULL OR parent_id <> id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_category_root ON categories(type, name) WHERE parent_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_category_child ON categories(parent_id, name) WHERE parent_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS payment_methods (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1))
);

CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL DEFAULT '#A8D94F',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1))
);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK(type IN ('INCOME','EXPENSE')),
  amount_cents INTEGER NOT NULL CHECK(amount_cents > 0 AND amount_cents <= 9999999999),
  category_id TEXT NOT NULL REFERENCES categories(id),
  subcategory_id TEXT REFERENCES categories(id),
  occurred_on TEXT NOT NULL,
  payment_method_id TEXT REFERENCES payment_methods(id),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  request_id TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS ix_transactions_date_type_deleted ON transactions(occurred_on, type, deleted_at);
CREATE INDEX IF NOT EXISTS ix_transactions_category_date ON transactions(category_id, occurred_on);

CREATE TABLE IF NOT EXISTS refunds (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL REFERENCES transactions(id),
  amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
  refunded_on TEXT NOT NULL,
  payment_method_id TEXT REFERENCES payment_methods(id),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  request_id TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS ix_refunds_transaction_deleted ON refunds(transaction_id, deleted_at);
CREATE INDEX IF NOT EXISTS ix_refunds_date_deleted ON refunds(refunded_on, deleted_at);

CREATE TABLE IF NOT EXISTS transaction_tags (
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id),
  PRIMARY KEY(transaction_id, tag_id)
);

CREATE TABLE IF NOT EXISTS templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('INCOME','EXPENSE')),
  amount_cents INTEGER CHECK(amount_cents IS NULL OR amount_cents > 0),
  category_id TEXT NOT NULL REFERENCES categories(id),
  subcategory_id TEXT REFERENCES categories(id),
  payment_method_id TEXT REFERENCES payment_methods(id),
  note TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1))
);

CREATE TABLE IF NOT EXISTS template_tags (
  template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id),
  PRIMARY KEY(template_id, tag_id)
);

CREATE TABLE IF NOT EXISTS budgets (
  id TEXT PRIMARY KEY,
  month TEXT NOT NULL,
  scope TEXT NOT NULL CHECK(scope IN ('TOTAL','CATEGORY')),
  category_id TEXT REFERENCES categories(id),
  amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  CHECK((scope='TOTAL' AND category_id IS NULL) OR (scope='CATEGORY' AND category_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_budget_total ON budgets(month) WHERE scope='TOTAL';
CREATE UNIQUE INDEX IF NOT EXISTS uq_budget_category ON budgets(month, category_id) WHERE scope='CATEGORY';
