-- 0003: keep the old version of a transaction when it is edited or deleted (D-27).
--
-- One append-only table. A row is written in the same transaction as the change
-- it describes, so either both happen or neither does.
--
-- transaction_id has no foreign key on purpose: for a 'delete' revision the
-- transaction no longer exists, and the revision must outlive it. user_id does
-- have one, so deleting a user removes that user's history with them.
--
-- old_row is the transaction as it was before the change: every column, with
-- datetimes as ISO-8601 UTC text. changed_at is a DATETIME in UTC (D-36).
-- source is who made the change, 'web' or 'telegram' (not the transaction's own
-- source column, which is kept inside old_row).

CREATE TABLE transaction_revisions (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id  INTEGER     NOT NULL,
    user_id         INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    action          TEXT        NOT NULL CHECK (action IN ('update', 'delete')),
    old_row         JSON        NOT NULL,
    changed_at      DATETIME    NOT NULL,
    source          TEXT        NOT NULL
);

-- "What happened to transaction N of this user?" is the only question asked.
CREATE INDEX ix_transaction_revisions_user_tx ON transaction_revisions (user_id, transaction_id);
