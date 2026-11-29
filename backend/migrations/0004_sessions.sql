-- 0004: server-side login sessions (D-30, D-39).
--
-- The browser holds a random token in an HttpOnly cookie; only its SHA-256 hash
-- is stored here, so a copy of the database cannot be used to log in. The hash
-- is the primary key: every request looks the session up by it.
--
-- Deleting a user removes that user's sessions (ON DELETE CASCADE). Dates are
-- DATETIME in UTC (D-36). A session is valid until expires_at; it is not
-- extended by use.

CREATE TABLE sessions (
    token_hash  TEXT        PRIMARY KEY,
    user_id     INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  DATETIME    NOT NULL,
    expires_at  DATETIME    NOT NULL
);

-- "Revoke all sessions of this user" and "delete this user's expired rows".
CREATE INDEX ix_sessions_user_id ON sessions (user_id);
