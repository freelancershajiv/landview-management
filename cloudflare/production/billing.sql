CREATE TABLE IF NOT EXISTS billing_commands (submission_key TEXT NOT NULL PRIMARY KEY,actor TEXT NOT NULL,fingerprint TEXT NOT NULL,result TEXT NOT NULL,recorded_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS live_bill_submission ON bills(idempotency_key) WHERE idempotency_key LIKE 'cf-bill:%';
CREATE INDEX IF NOT EXISTS live_receipt_token ON payment_receipts(verification_token);
CREATE INDEX IF NOT EXISTS live_invoice_items ON invoice_items(invoice_id);
CREATE INDEX IF NOT EXISTS live_receipt_payment ON payment_receipts(payment_id);
CREATE VIEW IF NOT EXISTS compliance_public_credentials AS SELECT id,title,title_bn,authority,authority_bn,category,CASE WHEN public_number=1 THEN registration_number ELSE '' END AS registration_number,issued_on,expires_on,verification_url,(public_image_approved=1 AND public_image<>'') AS has_public_image,CASE WHEN public_image_approved=1 THEN public_image ELSE '' END AS public_image FROM compliance_credentials WHERE verified=1 AND public_display=1 AND archived=0 AND (expires_on IS NULL OR expires_on>=date('now','+6 hours')) AND (issued_on IS NULL OR issued_on<=date('now','+6 hours'));

-- Additive settings only. Historical bills, invoices and payments are untouched.
CREATE TABLE IF NOT EXISTS billing_service_library (
 category TEXT NOT NULL CHECK(category IN ('Engineering Bill','Other Services Bill','Supervision Bill')),
 name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 250),
 unit TEXT NOT NULL CHECK(length(unit) BETWEEN 1 AND 80),
 default_rate TEXT NOT NULL DEFAULT '',
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 sort_order INTEGER NOT NULL DEFAULT 100 CHECK(sort_order BETWEEN 0 AND 10000),
 updated_at TEXT NOT NULL,
 updated_by TEXT NOT NULL,
 PRIMARY KEY(category,name)
);

-- Due bills are non-posting documents; their original invoices remain the only receivables.
CREATE TABLE IF NOT EXISTS due_bill_documents (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL, issued_at TEXT NOT NULL,
 issued_by TEXT NOT NULL, lines TEXT NOT NULL CHECK(json_valid(lines)),
 superseded_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS due_bill_one_active ON due_bill_documents(project_id) WHERE superseded_at IS NULL;
CREATE TABLE IF NOT EXISTS due_bill_payments (
 payment_id TEXT PRIMARY KEY, due_bill_id TEXT NOT NULL REFERENCES due_bill_documents(id)
);
CREATE INDEX IF NOT EXISTS due_bill_payment_lookup ON due_bill_payments(due_bill_id);
