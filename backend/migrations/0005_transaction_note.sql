-- 0005: a free-text note on a transaction (M16, FR-6.x "catatan").
--
-- Separate from `description` (the short label, max 255, which the categorizer
-- learns from): the note is for longer detail and is only searched, never parsed.
-- Nullable with no default, so existing rows stay valid and old revisions in
-- transaction_revisions (which have no "note" key) are read as "no note".

ALTER TABLE transactions ADD COLUMN note TEXT;
