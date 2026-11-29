-- M20: in-app notifications (pages.md 3.9) and session device label (pages.md 3.8).

CREATE TABLE notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind VARCHAR(20) NOT NULL,
    title VARCHAR(255) NOT NULL,
    target VARCHAR(255),
    read_at DATETIME,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX ix_notifications_user_created ON notifications (user_id, created_at);

ALTER TABLE sessions ADD COLUMN user_agent VARCHAR(200);
