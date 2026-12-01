-- Support custom day-interval recurring items (e.g. 28-day mobile data plans).

ALTER TABLE recurring_txs ADD COLUMN interval_days INTEGER;
