# Phase 10 — unified document design (approval preview)
Status: proposed shared primitives and nine synthetic document previews; **no current production renderer migrated**.
## Source audit
| Document family | Inspected implementation | Finding / migration plan |
|---|---|---|
| Invoices / due / individual | components/project-billing-document-revamp.tsx; components/project-billing-document.tsx; lib/billing-pdf-v4.ts; invoice CSS overrides | Approved green/navy A4 reference. Preserve compact payment and engineering tables, measured pagination, archival checks. |
| Money receipts | app/api/billing/receipt-print/route.ts; lib/receipt-pdf-v4.ts | Separate red/gray card design, receipt-level ID/reference, QR and allocations. Preserve receipt proof and conditional notes; no deletion of financial evidence. |
| Proposal / quotation | components/proposal-workspace.tsx; components/proposal-finance-billing-document.tsx | Uses legacy billing renderer; preserve proposal status and separate from issued debt. |
| Project statements | lib/project-statement-document-v43.ts; lib/project-statement-pdf-v43.ts | Separate red header, fixed A4 pagination and capture metadata. Preserve all financial summaries and privacy. |
| Certificates | components/certificate-document.tsx | Separate red/black letterhead, Bengali font, QR, signatories and length checks. Preserve original text and signing. |
| Detailed estimate | components/detailed-estimate-shell.tsx; components/detailed-estimate-workspace.tsx | Separate print flow, BOQ quantity/rate data; retain units and technical detail. |
| Summary estimate | components/summary-estimate-finance-workspace.tsx | Legacy invoice CSS and verification; preserve calculation and QR. |
| Ledger | app/admin/accounts/export/page.tsx | Red accent, different margins, ledger data; retain internal references and balance logic. |
| Other reports / ancillary prints | Navigation and finance reports route inspected; repository code search returned no results | Full repository-wide discovery remains incomplete; inventory remaining project management reports, site visits, employee records and registry outputs before migration. |
## Design contract
- A4 portrait, 8 mm side margins, white paper independent of theme, current green/navy brand, shared header/footer and developer credit.
- Financial amounts right aligned; 20% final amount column for compatible tables; rate/quantity retained only where meaningful.
- Compact payment tables without repeated reference/verification labels; receipt identity and audit data stay intact.
- QR only when a document has an actual verification contract. Demo placeholder never passes as verification.
- Repeat table headers, keep rows together; production pagination remains renderer-specific until long-document, Bangla, QR and export tests pass.
- Shared code provides escaped text/metadata/table/totals/page shell. Section HTML must be trusted, built from escaped data; use sample gallery before approval. No data access, no schema changes, no existing route changes.

## Phase 10.2 migration preview
The discovered live document renderers now consume shared palette tokens or page-local CSS variables. Receipts retain their measured export DOM; statements retain fixed pages; certificates retain original text, Bengali font, QR and signatures; proposals are explicitly labelled as proposals in print; estimates and ledgers preserve quantities and financial evidence. The approved invoice layout uses the same exact existing colors. The gallery remains synthetic and cannot issue documents. Print/PDF/JPG acceptance, long-page visual checks, and full repository inventory are outstanding until verified. Some legacy layouts retain existing renderer-specific margins and QR positions deliberately for compatibility. No data or permission changes.

## Phase 10.3
Actual invoice and proposal markup uses the approved A4 classes and shared stylesheet, with explicit measured-page hooks. Other document generators remain on their Phase 10.2 adapters and need separate migration. Production not authorized by this preview alone.

## Uploaded design reference (13 December 2026)
User supplied LAND_VIEW_Phase_10_Preview(1).html as the approved layout. The reference is the nine-page white A4 layout, 8 mm margins, 9.5 pt type, 19 pt green/navy wordmark, 14 pt title, pale metadata grid in owner/file/date/type/address/floor/area/status order, 11 pt left-aligned headings, navy table header, three-row 60%-width totals for undiscounted engineering bills, four-column payment table, and the exact footer order. Preserve actual QR and conditional mandatory financial evidence, use actual logo as noted in the reference, no preview watermark on issued documents. The reference fixture in the actual generator preview now uses 115,000 billed, 90,000 received, 25,000 due. Other document families remain unverified against this reference.

## Invoice-only restoration (14 December 2026)
At user request, restored the invoice renderer from production commit d971683, before Phase 10.3. The Phase 10.3 proposal renderer is preserved unchanged in components/proposal-a4-document.tsx and its caller selects that component explicitly. Measured A4 PDF/JPG/print and preview engine retains both template contracts, QR validation, pagination and snapshot safety. No billing calculation or data changes, no other document generators changed. Preview only pending tests and visual approval.
