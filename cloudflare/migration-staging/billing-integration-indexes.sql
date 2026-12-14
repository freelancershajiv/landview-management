-- Integration-copy safeguards. Do not apply to production until parity review.
CREATE UNIQUE INDEX IF NOT EXISTS migration_payment_submission_key ON payments(idempotency_key) WHERE idempotency_key IS NOT NULL AND trim(idempotency_key)<>'';
CREATE UNIQUE INDEX IF NOT EXISTS migration_discount_submission_key ON billing_discount_log(idempotency_key) WHERE idempotency_key IS NOT NULL AND trim(idempotency_key)<>'';
CREATE UNIQUE INDEX IF NOT EXISTS migration_writeoff_submission_key ON billing_writeoff_log(idempotency_key) WHERE idempotency_key IS NOT NULL AND trim(idempotency_key)<>'';
CREATE INDEX IF NOT EXISTS migration_bills_project_category ON bills(project_id,billing_category);
CREATE INDEX IF NOT EXISTS migration_invoices_project_category ON invoices(project_id,category);
CREATE INDEX IF NOT EXISTS migration_payments_project ON payments(project_id);
CREATE INDEX IF NOT EXISTS migration_allocations_invoice ON payment_invoice_allocations(invoice_id);
CREATE INDEX IF NOT EXISTS migration_service_allocations_project ON payment_service_allocations(project_id,service_key);
CREATE INDEX IF NOT EXISTS migration_adjustments_project_bill ON billing_adjustments(project_id,bill_id);
CREATE INDEX IF NOT EXISTS migration_writeoffs_project_category ON billing_writeoff_log(project_id,billing_category);
CREATE INDEX IF NOT EXISTS migration_transactions_project ON transactions(project_id);
