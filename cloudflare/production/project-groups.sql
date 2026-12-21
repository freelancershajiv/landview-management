-- Additive, empty on install. Install only after the Worker and sender understand pinned groups.
CREATE TABLE IF NOT EXISTS wa_project_groups(
 project TEXT PRIMARY KEY NOT NULL REFERENCES projects(id),
 jid TEXT UNIQUE NOT NULL, title TEXT NOT NULL, members INTEGER NOT NULL,
 visits INTEGER NOT NULL CHECK(visits IN(0,1)), billing INTEGER NOT NULL CHECK(billing IN(0,1)),
 finance INTEGER NOT NULL CHECK(finance IN(0,1)), revision INTEGER NOT NULL,
 actor TEXT NOT NULL, changed INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE TRIGGER IF NOT EXISTS wa_route_insert AFTER INSERT ON wa_project_groups
BEGIN
 UPDATE projects SET whatsapp_group_target='jid:'||NEW.jid, whatsapp_group_updates_enabled=NEW.finance WHERE id=NEW.project;
 UPDATE wa_outbox SET status='suppressed',note='Project group settings changed',claim=NULL,payload=NULL,changed=unixepoch()
 WHERE project=NEW.project AND status IN('pending','reserved') AND ((dedupe LIKE 'pg:%' AND (json_extract(payload,'$.jid') IS NOT NEW.jid OR CASE WHEN dedupe LIKE 'pg:visit:%' THEN NEW.visits ELSE NEW.billing END=0)) OR (dedupe LIKE 'pm:%' AND (NEW.finance=0 OR json_extract(payload,'$.groupTarget') IS NOT 'jid:'||NEW.jid)));
 INSERT INTO wa_erp_audit(actor,action,reference) SELECT NEW.actor,'Group settings v'||NEW.revision||' • visits '||NEW.visits||' / billing '||NEW.billing||' / finance '||NEW.finance,project_code FROM projects WHERE id=NEW.project;
END;
CREATE TRIGGER IF NOT EXISTS wa_route_update AFTER UPDATE ON wa_project_groups
BEGIN
 UPDATE projects SET whatsapp_group_target='jid:'||NEW.jid, whatsapp_group_updates_enabled=NEW.finance WHERE id=NEW.project;
 UPDATE wa_outbox SET status='suppressed',note='Project group settings changed',claim=NULL,payload=NULL,changed=unixepoch()
 WHERE project=NEW.project AND status IN('pending','reserved') AND ((dedupe LIKE 'pg:%' AND (json_extract(payload,'$.jid') IS NOT NEW.jid OR CASE WHEN dedupe LIKE 'pg:visit:%' THEN NEW.visits ELSE NEW.billing END=0)) OR (dedupe LIKE 'pm:%' AND (NEW.finance=0 OR json_extract(payload,'$.groupTarget') IS NOT 'jid:'||NEW.jid)));
 INSERT INTO wa_erp_audit(actor,action,reference) SELECT NEW.actor,'Group settings v'||NEW.revision||' • visits '||NEW.visits||' / billing '||NEW.billing||' / finance '||NEW.finance,project_code FROM projects WHERE id=NEW.project;
END;
CREATE TRIGGER IF NOT EXISTS wa_group_visit AFTER INSERT ON site_visits
WHEN NEW.visit_code IS NOT NULL
BEGIN
 INSERT INTO wa_outbox(dedupe,kind,project,reference,amount,created_by,payload)
 SELECT 'pg:visit:'||NEW.visit_code,'finance',NEW.project_id,NEW.visit_code,NULL,coalesce(NEW.created_by,'visit'),
 json_object('type','project-update','event','visit','jid',g.jid)
 FROM wa_project_groups g WHERE g.project=NEW.project_id AND g.visits=1
 AND (SELECT enabled FROM wa_controls WHERE singleton=1)=1
 ON CONFLICT(dedupe) DO NOTHING;
END;
CREATE TRIGGER IF NOT EXISTS wa_group_payment AFTER INSERT ON billing_commands
WHEN json_valid(NEW.result) AND json_extract(NEW.result,'$.saved')=1 AND json_extract(NEW.result,'$.paymentId') IS NOT NULL
BEGIN
 INSERT INTO wa_outbox(dedupe,kind,project,reference,amount,created_by,payload)
 SELECT 'pg:payment:'||p.id,'finance',p.project_id,'pg:'||p.id,p.amount,NEW.actor,
 json_object('type','project-update','event','payment','jid',g.jid)
 FROM payments p JOIN projects j ON j.id=p.project_id JOIN payment_receipts r ON r.payment_id=p.id

  JOIN wa_project_groups g ON g.project=p.project_id AND g.billing=1
  WHERE p.id=json_extract(NEW.result,'$.paymentId') AND p.idempotency_key='cf-payment:'||NEW.submission_key
  AND p.status='POSTED' AND p.approval_status='Approved' AND r.status='Issued' AND r.voided_at IS NULL
  AND r.receipt_code=json_extract(NEW.result,'$.receiptCode') AND r.amount=p.amount AND CAST(p.amount AS REAL)>0
 AND (SELECT enabled FROM wa_controls WHERE singleton=1)=1
 ON CONFLICT(dedupe) DO NOTHING;
END;
CREATE TRIGGER IF NOT EXISTS wa_group_invoice AFTER INSERT ON billing_commands
WHEN json_valid(NEW.result) AND json_extract(NEW.result,'$.saved')=1 AND json_extract(NEW.result,'$.kind') IN ('create','draft_issue') AND json_extract(NEW.result,'$.status')='ISSUED'
BEGIN
 INSERT INTO wa_outbox(dedupe,kind,project,reference,amount,created_by,payload)
 SELECT 'pg:invoice:'||i.id,'finance',i.project_id,'pg:'||i.id,i.amount,NEW.actor,
 json_object('type','project-update','event','invoice','jid',g.jid)
 FROM invoices i JOIN projects p ON p.id=i.project_id
  JOIN wa_project_groups g ON g.project=i.project_id AND g.billing=1
  WHERE i.invoice_code=json_extract(NEW.result,'$.invoiceCode') AND i.status='ISSUED'
  AND i.bill_code=json_extract(NEW.result,'$.billCode') AND CAST(i.amount AS REAL)>0
 AND (SELECT enabled FROM wa_controls WHERE singleton=1)=1
 ON CONFLICT(dedupe) DO NOTHING;
END;
