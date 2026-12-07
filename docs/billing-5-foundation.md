# Billing 5.0 — foundation
This branch consolidates top navigation and introduces a project-scoped, read-only overview using the existing authenticated project statement endpoint (receivable authority). It deliberately does not modify database tables, financial calculation logic, write APIs, historical records, or proposal migration. Existing bill/payment/edit/invoice routes remain available with project context; contract milestones remain on the existing workspace. This is a foundation, not a complete consolidation of write forms.

## Verification before release
- Build and typecheck, exercise authenticated admin/manager/accounts role and unauthorized access.
- Compare project summary with canonical statement and due list (including discounts, write-offs, unapplied advances, legacy manual payments, and credit/debit adjustments).
- Check LV-072, LV-243, LV-205, LV-281 if available, read-only unless a safe test fixture is used.
- Verify each scoped action retains the intended File ID, and returning to project refreshes canonical balances.
- Verify narrow mobile and desktop, light and dark, keyboard focus and horizontal tables.
- Verify all legacy links still resolve; do not remove any existing financial route until its replacement is verified.
- Later phases: integrate existing validated write forms, canonical overview, simplify dues, contextual exceptions, complete reports and production regression checks.
