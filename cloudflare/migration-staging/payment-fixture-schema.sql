-- SYNTHETIC FIXTURE DATABASE ONLY. Never apply to migrated or production data.
-- This is a constrained targeted-payment transaction model, not the production schema.
PRAGMA foreign_keys=ON;
CREATE TABLE fixture_project_caps (
 project_id TEXT NOT NULL, category TEXT NOT NULL CHECK(category IN ('Engineering Bill','Supervision Bill','Other Services Bill')),
 collectible_paisa INTEGER NOT NULL CHECK(typeof(collectible_paisa)='integer' AND collectible_paisa BETWEEN 0 AND 1000000000000),
 PRIMARY KEY(project_id,category)
);
CREATE TABLE fixture_invoices (
 id TEXT PRIMARY KEY NOT NULL, bill_id TEXT UNIQUE NOT NULL, project_id TEXT NOT NULL, category TEXT NOT NULL,
 amount_paisa INTEGER NOT NULL CHECK(typeof(amount_paisa)='integer' AND amount_paisa BETWEEN 1 AND 1000000000000),
 paid_paisa INTEGER NOT NULL CHECK(typeof(paid_paisa)='integer' AND paid_paisa BETWEEN 0 AND amount_paisa),
 due_paisa INTEGER GENERATED ALWAYS AS (amount_paisa-paid_paisa) STORED,
 status TEXT NOT NULL CHECK(status IN ('ISSUED','PARTIALLY PAID','PAID','VOID','DRAFT','ADJUSTED')),
 CHECK(status IN ('VOID','DRAFT','ADJUSTED') OR status=CASE WHEN paid_paisa=amount_paisa THEN 'PAID' WHEN paid_paisa>0 THEN 'PARTIALLY PAID' ELSE 'ISSUED' END),
 FOREIGN KEY(project_id,category) REFERENCES fixture_project_caps(project_id,category)
);
CREATE TABLE fixture_payments (
 id TEXT PRIMARY KEY NOT NULL, submission_key TEXT UNIQUE NOT NULL CHECK(length(submission_key) BETWEEN 8 AND 128),
 project_id TEXT NOT NULL, category TEXT NOT NULL,
 amount_paisa INTEGER NOT NULL CHECK(typeof(amount_paisa)='integer' AND amount_paisa BETWEEN 1 AND 1000000000000),
 targets_json TEXT NOT NULL CHECK(json_valid(targets_json) AND json_type(targets_json)='array'),
 actor TEXT NOT NULL CHECK(length(actor) BETWEEN 1 AND 128),
 created_at TEXT NOT NULL,
 FOREIGN KEY(project_id,category) REFERENCES fixture_project_caps(project_id,category)
);
CREATE TABLE fixture_allocations (
 payment_id TEXT NOT NULL REFERENCES fixture_payments(id), invoice_id TEXT NOT NULL REFERENCES fixture_invoices(id),
 amount_paisa INTEGER NOT NULL CHECK(typeof(amount_paisa)='integer' AND amount_paisa>0),
 PRIMARY KEY(payment_id,invoice_id)
);
CREATE TABLE fixture_receipts (
 receipt_no TEXT PRIMARY KEY NOT NULL, payment_id TEXT UNIQUE NOT NULL REFERENCES fixture_payments(id),
 amount_paisa INTEGER NOT NULL CHECK(typeof(amount_paisa)='integer' AND amount_paisa>0),
 created_at TEXT NOT NULL
);
CREATE TABLE fixture_payment_audit (
 payment_id TEXT PRIMARY KEY REFERENCES fixture_payments(id), actor TEXT NOT NULL,
 event TEXT NOT NULL CHECK(event='payment.recorded'), created_at TEXT NOT NULL
);
CREATE TRIGGER fixture_payment_validate BEFORE INSERT ON fixture_payments BEGIN
 SELECT CASE WHEN json_array_length(NEW.targets_json) NOT BETWEEN 1 AND 100 THEN RAISE(ABORT,'invalid target count') END;
 SELECT CASE WHEN NEW.category<>'Engineering Bill' AND json_array_length(NEW.targets_json)<>1 THEN RAISE(ABORT,'single target required') END;
 SELECT CASE WHEN EXISTS (
  SELECT 1 FROM json_each(NEW.targets_json) t WHERE t.type<>'object'
   OR COALESCE(json_type(t.value,'$.invoiceId'),'')<>'text'
   OR COALESCE(json_type(t.value,'$.amountPaisa'),'')<>'integer'
   OR json_extract(t.value,'$.amountPaisa') NOT BETWEEN 1 AND 1000000000000
 ) THEN RAISE(ABORT,'invalid target') END;
 SELECT CASE WHEN (SELECT COUNT(DISTINCT json_extract(t.value,'$.invoiceId')) FROM json_each(NEW.targets_json) t)<>json_array_length(NEW.targets_json)
  THEN RAISE(ABORT,'duplicate invoice target') END;
 SELECT CASE WHEN (SELECT SUM(json_extract(t.value,'$.amountPaisa')) FROM json_each(NEW.targets_json) t)<>NEW.amount_paisa
  THEN RAISE(ABORT,'allocation total mismatch') END;
 SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM fixture_project_caps c WHERE c.project_id=NEW.project_id AND c.category=NEW.category AND c.collectible_paisa>=NEW.amount_paisa)
  THEN RAISE(ABORT,'collectible balance exceeded') END;
 SELECT CASE WHEN EXISTS (
  SELECT 1 FROM json_each(NEW.targets_json) t LEFT JOIN fixture_invoices i ON i.id=json_extract(t.value,'$.invoiceId')
  WHERE i.id IS NULL OR i.project_id<>NEW.project_id OR i.category<>NEW.category
   OR i.status NOT IN ('ISSUED','PARTIALLY PAID') OR i.due_paisa<json_extract(t.value,'$.amountPaisa')
 ) THEN RAISE(ABORT,'invalid or stale invoice balance') END;
END;
CREATE TRIGGER fixture_payment_apply AFTER INSERT ON fixture_payments BEGIN
 INSERT INTO fixture_allocations(payment_id,invoice_id,amount_paisa)
 SELECT NEW.id,json_extract(t.value,'$.invoiceId'),json_extract(t.value,'$.amountPaisa') FROM json_each(NEW.targets_json) t;
 UPDATE fixture_invoices SET
 paid_paisa=paid_paisa+(SELECT amount_paisa FROM fixture_allocations WHERE payment_id=NEW.id AND invoice_id=fixture_invoices.id),
 status=CASE WHEN paid_paisa+(SELECT amount_paisa FROM fixture_allocations WHERE payment_id=NEW.id AND invoice_id=fixture_invoices.id)=amount_paisa THEN 'PAID' ELSE 'PARTIALLY PAID' END
 WHERE id IN (SELECT invoice_id FROM fixture_allocations WHERE payment_id=NEW.id);
 UPDATE fixture_project_caps SET collectible_paisa=collectible_paisa-NEW.amount_paisa WHERE project_id=NEW.project_id AND category=NEW.category;
 INSERT INTO fixture_receipts(receipt_no,payment_id,amount_paisa,created_at) VALUES('TEST-RCP-'||NEW.id,NEW.id,NEW.amount_paisa,NEW.created_at);
 INSERT INTO fixture_payment_audit(payment_id,actor,event,created_at) VALUES(NEW.id,NEW.actor,'payment.recorded',NEW.created_at);
END;
-- Fixture ledger is append-only through this interface.
CREATE TRIGGER fixture_payment_no_update BEFORE UPDATE ON fixture_payments BEGIN SELECT RAISE(ABORT,'payment immutable'); END;
CREATE TRIGGER fixture_payment_no_delete BEFORE DELETE ON fixture_payments BEGIN SELECT RAISE(ABORT,'payment immutable'); END;
