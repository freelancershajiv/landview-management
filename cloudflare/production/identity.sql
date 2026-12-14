CREATE TABLE IF NOT EXISTS client_access (token_hash TEXT PRIMARY KEY,project_id TEXT NOT NULL,phone_hash TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS client_expiry ON client_access(expires_at);
