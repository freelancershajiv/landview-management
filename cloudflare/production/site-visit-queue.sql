CREATE TABLE IF NOT EXISTS site_visit_delivery_jobs (
 visit_code TEXT NOT NULL,
 destination TEXT NOT NULL CHECK(destination IN ('group','client')),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','sent','failed','review','skipped')),
 lease TEXT, expires_at INTEGER, attempts INTEGER NOT NULL DEFAULT 0,
 next_try INTEGER NOT NULL DEFAULT (unixepoch()), updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
 reason TEXT,
 PRIMARY KEY(visit_code,destination)
);
CREATE INDEX IF NOT EXISTS site_visit_delivery_pending ON site_visit_delivery_jobs(status,next_try);
CREATE INDEX IF NOT EXISTS site_visit_delivery_expired ON site_visit_delivery_jobs(status,expires_at);
CREATE TRIGGER IF NOT EXISTS enqueue_site_visit_delivery AFTER INSERT ON site_visits
WHEN NEW.whatsapp_publish_status='queued' AND NEW.whatsapp_publish_reason='D1 delivery queue v1'
BEGIN
 INSERT INTO site_visit_delivery_jobs(visit_code,destination) VALUES(NEW.visit_code,'group');
 INSERT INTO site_visit_delivery_jobs(visit_code,destination) VALUES(NEW.visit_code,'client');
END;
