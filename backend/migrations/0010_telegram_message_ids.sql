-- Telegram bot usability overhaul: track the user message and bot confirmation
-- message ids so editing a Telegram message updates the transaction in place
-- (instead of creating a duplicate) and replying to a receipt confirmation updates it.

ALTER TABLE transactions ADD COLUMN telegram_message_id INTEGER;
ALTER TABLE transactions ADD COLUMN bot_message_id INTEGER;

CREATE INDEX ix_transactions_user_tg_msg ON transactions (user_id, telegram_message_id);
CREATE INDEX ix_transactions_user_bot_msg ON transactions (user_id, bot_message_id);
