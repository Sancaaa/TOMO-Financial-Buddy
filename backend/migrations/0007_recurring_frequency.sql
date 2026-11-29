-- 0007: recurring items get a frequency and an optional end (M18, pages.md 6.3).
--
-- frequency: weekly | monthly | yearly. Every existing row stays monthly, so nothing
-- changes for them. `weekday` (0 = Senin ... 6 = Minggu) is used by weekly rows only,
-- `month` (1..12) by yearly rows only; the day of a monthly or yearly row is still
-- `day_of_month` (1..28). An installment is a row with an end: `ends_after` (the total
-- number of payments) or `end_date` (no payment after it). `runs_done` counts the
-- payments already created, so "ke-3 dari 12" and the stop after the last one need no
-- scan of the transactions. All new columns are nullable or have a default, so no table
-- rebuild is needed.

ALTER TABLE recurring_txs ADD COLUMN frequency VARCHAR(10) NOT NULL DEFAULT 'monthly';
ALTER TABLE recurring_txs ADD COLUMN weekday INTEGER;
ALTER TABLE recurring_txs ADD COLUMN month INTEGER;
ALTER TABLE recurring_txs ADD COLUMN ends_after INTEGER;
ALTER TABLE recurring_txs ADD COLUMN end_date DATE;
ALTER TABLE recurring_txs ADD COLUMN runs_done INTEGER NOT NULL DEFAULT 0;
