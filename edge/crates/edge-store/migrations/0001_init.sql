-- Local database of the edge server. Dates: ISO-8601 UTC text. Money: REAL (same as the cloud).
-- Ids of reference data are the cloud's ObjectIds; ids created here are UUID v7 (or `c_<uuid>` for customers).

-- meta is created by the migration runner itself (it stores schema_version).

CREATE TABLE users (
  id TEXT PRIMARY KEY, email TEXT NOT NULL, name TEXT NOT NULL, lastname TEXT,
  password_hash TEXT NOT NULL, role TEXT, deleted_at TEXT, updated_at TEXT NOT NULL
);
CREATE INDEX users_email ON users(email);

CREATE TABLE roles (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, deleted_at TEXT, updated_at TEXT NOT NULL);
CREATE TABLE permissions (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, resource TEXT NOT NULL, action TEXT NOT NULL,
  deleted_at TEXT, updated_at TEXT NOT NULL
);
CREATE TABLE role_permissions (
  id TEXT PRIMARY KEY, role_id TEXT NOT NULL, permission_id TEXT NOT NULL, deleted_at TEXT, updated_at TEXT NOT NULL
);
CREATE TABLE user_roles (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, role_id TEXT NOT NULL, deleted_at TEXT, updated_at TEXT NOT NULL
);

CREATE TABLE categories (id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT, deleted_at TEXT, updated_at TEXT NOT NULL);
CREATE TABLE products (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, price REAL NOT NULL, barcode TEXT,
  stock REAL NOT NULL DEFAULT 0, category_id TEXT, discount REAL NOT NULL DEFAULT 0, unity TEXT NOT NULL DEFAULT 'UN',
  iva REAL NOT NULL DEFAULT 10, deleted_at TEXT, updated_at TEXT NOT NULL
);
CREATE INDEX products_barcode ON products(barcode);
CREATE INDEX products_name ON products(name);

CREATE TABLE customers (
  id TEXT PRIMARY KEY, cloud_id TEXT, client_id TEXT UNIQUE, ruc TEXT, name TEXT NOT NULL, email TEXT, phone TEXT,
  address TEXT, dirty INTEGER NOT NULL DEFAULT 0, deleted_at TEXT, updated_at TEXT NOT NULL
);
CREATE INDEX customers_ruc ON customers(ruc);

CREATE TABLE checkouts (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, invoice_prefix TEXT NOT NULL, invoice_middle TEXT NOT NULL,
  invoice_sequence INTEGER NOT NULL DEFAULT 0, is_principal INTEGER NOT NULL DEFAULT 0, deleted_at TEXT, updated_at TEXT NOT NULL
);

CREATE TABLE number_blocks (
  id TEXT PRIMARY KEY, checkout_id TEXT NOT NULL, from_seq INTEGER NOT NULL, to_seq INTEGER NOT NULL,
  next_seq INTEGER NOT NULL, cloud_block_id TEXT, created_at TEXT NOT NULL,
  CHECK (from_seq >= 1 AND to_seq >= from_seq AND next_seq >= from_seq AND next_seq <= to_seq + 1)
);
CREATE INDEX number_blocks_checkout ON number_blocks(checkout_id, created_at);

CREATE TABLE cash_registers (
  id TEXT PRIMARY KEY, cloud_id TEXT, checkout_id TEXT NOT NULL, opened_by TEXT NOT NULL, closed_by TEXT,
  opened_at TEXT NOT NULL, closed_at TEXT, status TEXT NOT NULL, initial_cash REAL NOT NULL DEFAULT 0,
  expected_money TEXT, missing_money TEXT, opening_notes TEXT, closing_notes TEXT,
  dirty INTEGER NOT NULL DEFAULT 0, deleted_at TEXT, updated_at TEXT NOT NULL
);
-- a checkout never has two open registers
CREATE UNIQUE INDEX cash_registers_one_open ON cash_registers(checkout_id) WHERE status = 'OPEN' AND deleted_at IS NULL;

CREATE TABLE sales (
  id TEXT PRIMARY KEY, client_id TEXT NOT NULL UNIQUE, cloud_id TEXT, sale_number TEXT NOT NULL, status TEXT NOT NULL,
  total REAL NOT NULL DEFAULT 0, subtotal REAL NOT NULL DEFAULT 0, tax REAL NOT NULL DEFAULT 0, discount REAL NOT NULL DEFAULT 0,
  user_id TEXT NOT NULL, customer_id TEXT, checkout_id TEXT NOT NULL, cash_register_id TEXT NOT NULL, notes TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
-- one cart per (cashier, checkout); an invoice number is used by one completed sale only
CREATE UNIQUE INDEX sales_one_draft ON sales(user_id, checkout_id) WHERE status = 'DRAFT';
CREATE UNIQUE INDEX sales_number_unique ON sales(sale_number) WHERE status <> 'DRAFT';
CREATE INDEX sales_user_created ON sales(user_id, created_at);

CREATE TABLE sale_items (
  id TEXT PRIMARY KEY, sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE, product_id TEXT NOT NULL,
  quantity INTEGER NOT NULL, unit_price REAL NOT NULL, total REAL NOT NULL, list_price REAL, discount_percent INTEGER,
  deleted_at TEXT, deleted_by TEXT, requested_by TEXT, created_at TEXT NOT NULL
);
CREATE INDEX sale_items_sale ON sale_items(sale_id);

CREATE TABLE transactions (
  id TEXT PRIMARY KEY, sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE, payment_method TEXT NOT NULL,
  movement TEXT NOT NULL DEFAULT 'INCOME', amount REAL NOT NULL, voucher_identifier TEXT, user_id TEXT NOT NULL,
  checkout_id TEXT NOT NULL, cash_register_id TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX transactions_register ON transactions(cash_register_id);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, refresh_before TEXT NOT NULL,
  last_activity_at TEXT NOT NULL, user_agent TEXT, ip TEXT
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE login_attempts (user_id TEXT PRIMARY KEY, attempts INTEGER NOT NULL DEFAULT 0, locked_until TEXT);
CREATE TABLE settings (name TEXT PRIMARY KEY, "values" TEXT NOT NULL, updated_at TEXT NOT NULL);

CREATE TABLE outbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, type TEXT NOT NULL, payload TEXT NOT NULL,
  occurred_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','inflight','applied','rejected')),
  attempts INTEGER NOT NULL DEFAULT 0, code TEXT, message TEXT, cloud_id TEXT, created_at TEXT NOT NULL, depends_on TEXT
);
CREATE INDEX outbox_status ON outbox(status, seq);

CREATE TABLE sync_state (entity TEXT PRIMARY KEY, cursor TEXT, last_pull_at TEXT);