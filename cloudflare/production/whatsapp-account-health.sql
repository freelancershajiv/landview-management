-- Snapshot only. Keep account checks independent of queue sender permissions.
CREATE TABLE IF NOT EXISTS wa_account_health(
 sender TEXT PRIMARY KEY,
 state TEXT NOT NULL CHECK(state IN ('connected','reconnecting','disconnected','never_connected','mismatch','unknown')),
 seen INTEGER NOT NULL,
 last_connected INTEGER
);