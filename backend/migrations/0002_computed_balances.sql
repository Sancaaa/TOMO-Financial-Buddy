-- 0002: balances are computed from transactions, not stored (D-26).
--
-- accounts.balance is dropped; accounts.opening_balance becomes NOT NULL DEFAULT 0.
-- SQLite cannot add NOT NULL to an existing column, and a table rebuild would
-- DROP the accounts table while other tables point at it (with foreign keys ON
-- that fires ON DELETE SET NULL on transactions). So the column is replaced
-- instead: rename the old one, add a new one, fill it, drop both old columns.
-- RENAME/DROP COLUMN need SQLite 3.35 or newer.

ALTER TABLE accounts RENAME COLUMN opening_balance TO opening_balance_old;
ALTER TABLE accounts ADD COLUMN opening_balance BIGINT NOT NULL DEFAULT 0;

-- Keep every balance the app showed before this migration: the new opening
-- balance is the stored balance minus the effect of the account's transactions.
-- On a database with no accounts or no drift this equals the old opening_balance
-- (or 0 where it was NULL).
UPDATE accounts SET opening_balance = balance - (
    COALESCE((
        SELECT SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE -t.amount END)
        FROM transactions t
        WHERE t.account_id = accounts.id
    ), 0)
    + COALESCE((
        SELECT SUM(t.amount)
        FROM transactions t
        WHERE t.type = 'transfer' AND t.dest_account_id = accounts.id
    ), 0)
);

ALTER TABLE accounts DROP COLUMN opening_balance_old;
ALTER TABLE accounts DROP COLUMN balance;

-- The balance query filters on (user_id, account_id) and (user_id, dest_account_id).
CREATE INDEX ix_transactions_user_account      ON transactions (user_id, account_id);
CREATE INDEX ix_transactions_user_dest_account ON transactions (user_id, dest_account_id);
