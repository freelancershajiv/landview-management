CREATE TABLE IF NOT EXISTS wa_site_visit_client (
 visit_code TEXT PRIMARY KEY NOT NULL,
 project_id TEXT NOT NULL,
 recipient TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('sending','sent','failed','review')),
 lease TEXT,
 message_id TEXT,
 media_count INTEGER NOT NULL DEFAULT 0,
 attempts INTEGER NOT NULL DEFAULT 0,
 reason TEXT,
 updated_at TEXT NOT NULL,
 sent_at TEXT
);
