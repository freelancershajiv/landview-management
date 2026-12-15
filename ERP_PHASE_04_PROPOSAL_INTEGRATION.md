# ERP 7.0 Phase 4 — Project & proposal integration

Candidate implementation: signed management-domain transactions for atomic proposal save, status transition, acceptance and conversion. Service and additional header discounts reconcile in integer paisa; accepted proposals create one canonical bill, invoice and already-invoiced milestone per positive gross service line, contracts grouped by canonical service, project workflows and existing responsibility task templates. Fully discounted lines have ADJUSTED invoices and zero collectible balance. Work starts at bill issuance; final delivery requires full payment. Existing converted records are read-only and validated for original line/invoice links; replay never alters bills, payments or receipts. Legacy independent discount POST and legacy conversion write remain retired. Website enquiries are linked to newly created proposals in the same batch. Proposal saves carry a submission key and fingerprint; stale revisions and conflicting codes fail closed. No live schema migration is required. No real test records or WhatsApp messages.

## Read-only historical reconciliation (2026-12-15)

- PROP-2026-0003 → LV-279: 10 positive service lines, 10 linked bills, 10 linked invoices.
- PROP-2026-0010 → LV-281: 12 positive service lines, 12 linked bills, 12 linked invoices.

No missing original line-to-invoice links found; no historical modifications made. Do not invent receipts or alter legacy financial allocations. Existing historical amounts and payment history remain untouched.

## Release gate

Require exact-head Cloudflare fixture regression (including actual schema, failed-mid-batch rollback, permissions, replay, subsequent payment/receipt), full quality/build checks, signed Worker module/binding verification and coordinated Worker + one Vercel production release. Verify live domain SHA and production health, then start Phase 5. No new schema or secrets needed; retain previous Worker version and previous Vercel deployment for rollback.
