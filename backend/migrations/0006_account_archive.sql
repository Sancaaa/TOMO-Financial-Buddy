-- 0006: archive an account instead of deleting it (M17, FR-6.6).
--
-- NULL means active; a timestamp (UTC, like every DateTime here) means archived
-- at that moment. Archived accounts keep their history and still count in the net
-- worth, but leave the pickers. Nullable with no default, so every existing account
-- stays active and no table rebuild is needed.

ALTER TABLE accounts ADD COLUMN archived_at DATETIME;
