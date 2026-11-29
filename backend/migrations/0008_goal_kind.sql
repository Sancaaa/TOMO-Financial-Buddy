-- 0008: goals get a kind, a priority, an icon and a switch, plus a deposit history
-- (M18, pages.md 6.4).
--
-- kind: tabungan | sisihan (dana sisihan). priority: 1 tinggi, 2 sedang, 3 rendah.
-- reserve_in_safe: hold this period's need back from "sisa aman". Existing goals become
-- tabungan, priority 2, no reserve.
--
-- goal_deposits records every contribution made through POST /goals/{id}/contribute
-- (positive = deposit, negative = withdrawal). There is NO backfill: goals that existed
-- before this migration have no history, theirs starts now. `transaction_id` points at
-- the transfer that moved real money (none for a goal without an account); it has no
-- foreign key on purpose, so the history outlives a deleted transaction.

ALTER TABLE saving_goals ADD COLUMN kind VARCHAR(10) NOT NULL DEFAULT 'tabungan';
ALTER TABLE saving_goals ADD COLUMN priority INTEGER NOT NULL DEFAULT 2;
ALTER TABLE saving_goals ADD COLUMN icon VARCHAR(16);
ALTER TABLE saving_goals ADD COLUMN reserve_in_safe BOOLEAN NOT NULL DEFAULT 0;

CREATE TABLE goal_deposits (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER  NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    goal_id         INTEGER  NOT NULL REFERENCES saving_goals(id) ON DELETE CASCADE,
    amount          BIGINT   NOT NULL,
    occurred_at     DATETIME NOT NULL,
    transaction_id  INTEGER,
    created_at      DATETIME NOT NULL
);
CREATE INDEX ix_goal_deposits_user_goal ON goal_deposits (user_id, goal_id);
