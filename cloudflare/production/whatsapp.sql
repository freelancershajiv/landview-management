-- Install alongside billing.sql. Only successful live commands create new work.
-- Existing documents, imports and old provider outboxes are never replayed.
CREATE TABLE IF NOT EXISTS wa_controls (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN(0,1)),
  scheduled_reminders INTEGER NOT NULL DEFAULT 0 CHECK(scheduled_reminders IN(0,1))
);
INSERT OR IGNORE INTO wa_controls(singleton) VALUES(1);
CREATE TABLE IF NOT EXISTS wa_outbox (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  dedupe TEXT UNIQUE NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('payment','finance','invoice','reminder','visit')),
  project TEXT NOT NULL, reference TEXT NOT NULL, recipient TEXT, amount TEXT,
  created_by TEXT NOT NULL, created INTEGER NOT NULL DEFAULT(unixepoch()),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','reserved','sending','sent','suppressed','review','failed')),
  attempts INTEGER NOT NULL DEFAULT 0, next_try INTEGER NOT NULL DEFAULT(unixepoch()),
  changed INTEGER NOT NULL DEFAULT(unixepoch()), claim TEXT, provider TEXT, note TEXT, payload TEXT
);
CREATE INDEX IF NOT EXISTS wa_pending ON wa_outbox(status,next_try,kind);
CREATE INDEX IF NOT EXISTS wa_recent ON wa_outbox(created DESC);
CREATE TABLE IF NOT EXISTS wa_heartbeat (
  sender TEXT PRIMARY KEY, group_ok INTEGER, group_hash TEXT, connected INTEGER NOT NULL, verified INTEGER NOT NULL, sending INTEGER NOT NULL, seen INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS wa_payment_posted AFTER INSERT ON billing_commands
WHEN json_valid(NEW.result) AND json_extract(NEW.result,'$.saved')=1 AND json_extract(NEW.result,'$.paymentId') IS NOT NULL
BEGIN
  INSERT INTO wa_outbox(dedupe,kind,project,reference,recipient,amount,created_by)
  SELECT k.kind||':'||p.id,k.kind,p.project_id,p.id,CASE WHEN k.kind='payment' THEN j.phone_number_snapshot END,p.amount,NEW.actor
  FROM payments p JOIN projects j ON j.id=p.project_id JOIN payment_receipts r ON r.payment_id=p.id
  JOIN (SELECT 'payment' AS kind UNION ALL SELECT 'finance') k
  WHERE p.id=json_extract(NEW.result,'$.paymentId') AND p.idempotency_key='cf-payment:'||NEW.submission_key
  AND p.status='POSTED' AND p.approval_status='Approved' AND r.status='Issued' AND r.voided_at IS NULL
  AND r.receipt_code=json_extract(NEW.result,'$.receiptCode') AND r.amount=p.amount AND CAST(p.amount AS REAL)>0
  AND (k.kind='finance' OR (j.whatsapp_updates_enabled=1 AND j.whatsapp_number_status='active' AND j.whatsapp_number_checked_at IS NOT NULL AND j.whatsapp_checked_phone IS NOT NULL))
  ON CONFLICT(dedupe) DO NOTHING;
END;
CREATE TRIGGER IF NOT EXISTS wa_invoice_issued AFTER INSERT ON billing_commands
WHEN json_valid(NEW.result) AND json_extract(NEW.result,'$.saved')=1 AND json_extract(NEW.result,'$.kind') IN ('create','draft_issue') AND json_extract(NEW.result,'$.status')='ISSUED'
BEGIN
  INSERT INTO wa_outbox(dedupe,kind,project,reference,recipient,amount,created_by)
  SELECT 'invoice:'||i.id,'invoice',i.project_id,i.id,p.phone_number_snapshot,i.amount,NEW.actor
  FROM invoices i JOIN projects p ON p.id=i.project_id
  WHERE i.invoice_code=json_extract(NEW.result,'$.invoiceCode') AND i.status='ISSUED'
  AND i.bill_code=json_extract(NEW.result,'$.billCode') AND CAST(i.amount AS REAL)>0
  AND p.whatsapp_updates_enabled=1 AND p.whatsapp_number_status='active' AND p.whatsapp_number_checked_at IS NOT NULL AND p.whatsapp_checked_phone IS NOT NULL
  ON CONFLICT(dedupe) DO NOTHING;
END;
-- A change to the project phone invalidates prior consent for that address.
CREATE TRIGGER IF NOT EXISTS wa_phone_changed AFTER UPDATE OF phone_number_snapshot ON projects
WHEN NEW.phone_number_snapshot IS NOT OLD.phone_number_snapshot
BEGIN
  UPDATE projects SET whatsapp_updates_enabled=0,whatsapp_number_status='unknown',whatsapp_checked_phone=NULL,whatsapp_number_checked_at=NULL WHERE id=NEW.id;
  UPDATE wa_outbox SET status='suppressed',note='Number changed',claim=NULL,changed=unixepoch()
    WHERE project=NEW.id AND kind IN ('invoice','payment','reminder') AND status IN ('pending','reserved');
END;
