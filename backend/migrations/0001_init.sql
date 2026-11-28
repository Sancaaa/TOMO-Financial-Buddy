-- 0001: the whole schema, written fresh for SQLite (D-28, D-29).
--
-- Money columns are BIGINT whole rupiah (D-25). SQLite gives any type name that
-- contains "INT" 8-byte integer storage; the cap of 10^15 per amount is enforced
-- by the API schemas, not here.
--
-- Dates and times are TEXT underneath. DATETIME columns hold UTC (the
-- UtcDateTime type in app/core/database.py does the conversion); DATE columns
-- hold a plain local calendar date.
--
-- Keep app/models/ in step with this file by hand. The tests run on a database
-- built from this file, so a mismatch shows up as a failing test.
--
-- The runner (app/core/migrate.py) wraps this file in BEGIN ... COMMIT together
-- with its schema_migrations row, so do not add transaction statements here.

CREATE TABLE schema_migrations (
    name        TEXT PRIMARY KEY,
    applied_at  TEXT NOT NULL
);

CREATE TABLE users (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    username          VARCHAR(50)  NOT NULL UNIQUE,
    password_hash     VARCHAR(255) NOT NULL,
    is_admin          BOOLEAN      NOT NULL DEFAULT 0,
    telegram_chat_id  VARCHAR(50),
    settings          JSON         NOT NULL DEFAULT '{}',
    created_at        DATETIME     NOT NULL
);
-- One Telegram chat belongs to at most one user; many users may have none.
CREATE UNIQUE INDEX uq_users_telegram_chat_id
    ON users (telegram_chat_id) WHERE telegram_chat_id IS NOT NULL;

CREATE TABLE categories (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id          INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name             VARCHAR(60) NOT NULL,
    icon             VARCHAR(40),
    type             VARCHAR(10) NOT NULL DEFAULT 'expense',  -- expense | income
    monthly_budget   BIGINT,                                  -- default budget; NULL = none
    budget_rollover  BOOLEAN     NOT NULL DEFAULT 0,
    parent_id        INTEGER REFERENCES categories(id) ON DELETE SET NULL
);
CREATE INDEX ix_categories_user_id ON categories (user_id);
CREATE INDEX ix_categories_name ON categories (name);

CREATE TABLE accounts (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id          INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name             VARCHAR(60) NOT NULL,
    type             VARCHAR(20) NOT NULL DEFAULT 'cash',     -- cash | bank | ewallet
    balance          BIGINT      NOT NULL DEFAULT 0,          -- stored until D-26 lands
    opening_balance  BIGINT                                   -- baseline for reconcile; NULL = none yet
);
CREATE INDEX ix_accounts_user_id ON accounts (user_id);

CREATE TABLE receipts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    file_path   TEXT         NOT NULL,
    ocr_status  VARCHAR(10)  NOT NULL DEFAULT 'pending',      -- done | failed | pending
    merchant    VARCHAR(120),
    total       BIGINT,                                       -- NULL when the OCR total was unusable
    occurred_at DATETIME,
    ocr_raw     JSON,                                         -- the LLM answer as received
    created_at  DATETIME     NOT NULL
);
CREATE INDEX ix_receipts_user_id ON receipts (user_id);

CREATE TABLE transactions (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount          BIGINT      NOT NULL,
    type            VARCHAR(10) NOT NULL,                     -- expense | income | transfer
    category_id     INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    account_id      INTEGER REFERENCES accounts(id)   ON DELETE SET NULL,
    dest_account_id INTEGER REFERENCES accounts(id)   ON DELETE SET NULL,
    receipt_id      INTEGER REFERENCES receipts(id)   ON DELETE SET NULL,
    description     VARCHAR(255),
    occurred_at     DATETIME    NOT NULL,
    source          VARCHAR(20) NOT NULL DEFAULT 'web',       -- web | telegram | ocr | recurring | import
    raw_input       TEXT,
    created_at      DATETIME    NOT NULL
);
CREATE INDEX ix_transactions_user_id     ON transactions (user_id);
CREATE INDEX ix_transactions_type        ON transactions (type);
CREATE INDEX ix_transactions_category_id ON transactions (category_id);
CREATE INDEX ix_transactions_account_id  ON transactions (account_id);
CREATE INDEX ix_transactions_occurred_at ON transactions (occurred_at);

CREATE TABLE keyword_rules (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    keyword      VARCHAR(40) NOT NULL,
    category_id  INTEGER     NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    hits         INTEGER     NOT NULL DEFAULT 1,
    CONSTRAINT uq_keyword_category UNIQUE (keyword, category_id)
);
CREATE INDEX ix_keyword_rules_user_id ON keyword_rules (user_id);
CREATE INDEX ix_keyword_rules_keyword ON keyword_rules (keyword);

CREATE TABLE budgets (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category_id  INTEGER REFERENCES categories(id) ON DELETE CASCADE,  -- NULL = total budget
    period       VARCHAR(7),                                           -- 'YYYY-MM'; NULL = recurring default
    amount       BIGINT  NOT NULL
);
CREATE INDEX ix_budgets_user_id ON budgets (user_id);
CREATE INDEX ix_budget_scope ON budgets (category_id, period);

CREATE TABLE budget_alerts (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category_id  INTEGER,                                              -- NULL = total; no FK on purpose
    period       VARCHAR(7) NOT NULL,
    threshold    INTEGER NOT NULL,                                     -- 80 | 100
    sent_at      DATETIME NOT NULL
);
CREATE INDEX ix_budget_alerts_user_id ON budget_alerts (user_id);

CREATE TABLE recurring_txs (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id       INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount        BIGINT      NOT NULL,
    type          VARCHAR(10) NOT NULL DEFAULT 'expense',
    category_id   INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    account_id    INTEGER REFERENCES accounts(id)   ON DELETE SET NULL,
    description   VARCHAR(255),
    day_of_month  INTEGER     NOT NULL DEFAULT 1,                      -- 1..28
    active        BOOLEAN     NOT NULL DEFAULT 1,
    next_run      DATE        NOT NULL,
    last_run      DATE,
    created_at    DATETIME    NOT NULL
);
CREATE INDEX ix_recurring_txs_user_id ON recurring_txs (user_id);
CREATE INDEX ix_recurring_txs_next_run ON recurring_txs (next_run);

CREATE TABLE saving_goals (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id        INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name           VARCHAR(80) NOT NULL,
    target_amount  BIGINT      NOT NULL,
    saved_amount   BIGINT      NOT NULL DEFAULT 0,
    target_date    DATE,
    account_id     INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
    created_at     DATETIME    NOT NULL
);
CREATE INDEX ix_saving_goals_user_id ON saving_goals (user_id);
