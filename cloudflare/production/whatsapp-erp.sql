-- Additive WhatsApp ERP audit and exact submitted text, with no legacy replay.
CREATE TABLE IF NOT EXISTS wa_erp_audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL, action TEXT NOT NULL,
 reference TEXT NOT NULL, created INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE TABLE IF NOT EXISTS wa_message_archive (
 id TEXT PRIMARY KEY, body TEXT NOT NULL, target TEXT NOT NULL, created INTEGER NOT NULL DEFAULT(unixepoch())
);
