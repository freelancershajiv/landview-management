# Invoice lifecycle — consolidated upgrade
- Staff-only project-scoped lifecycle screen: Due Bill versions and exact linked payment history, timeline, verified receipt access and manual WhatsApp verification links.
- Existing reconciliation engine remains authoritative; index lookups replace repeated global scans without changing evidence rules.
- Installment plans are append-only operational milestones, not invoices, receipts or payment allocations. A changed balance requires review.
- Monthly project checkpoints archive reviewed events and a fingerprint. This is not a hard accounting period lock; later historical corrections remain possible, and a new checkpoint preserves the earlier archive.
- Bulk invoice printing uses the existing category packet. Bulk receipts produce one printable PDF packet for up to 30 selected receipts, with exact project and receipt validation; any unavailable receipt fails the whole packet.
- No new tables, no balance or ledger writes, no automatic messaging. All metadata is stored under a project-specific prefix in the existing billing_commands audit table.
