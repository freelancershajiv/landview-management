-- ERP 8.0 Performance Edition, Phase 03.
-- Additive, idempotent indexes only; do not change ledger records or financial rules.
-- Apply only to the confirmed production management DB after verification.
CREATE INDEX IF NOT EXISTS erp8_pm_ledger_project_date_id ON project_management_ledger(project_id, entry_date, id);
CREATE INDEX IF NOT EXISTS erp8_pm_expenses_project_date_id ON expenses(project_id, expense_date, id);
CREATE INDEX IF NOT EXISTS erp8_pm_contracts_project_active_category_id ON project_contractor_contracts(project_id, active, category, id);
CREATE INDEX IF NOT EXISTS erp8_pm_bills_project_date_id ON project_contractor_bills(project_id, bill_date, id);
CREATE INDEX IF NOT EXISTS erp8_pm_history_project_date_id ON management_history(project_id, transaction_date, id);
CREATE INDEX IF NOT EXISTS erp8_pm_transactions_project_date_id ON transactions(project_id, transaction_date, id);
-- The summary already has a unique project_id index; do not duplicate it.
