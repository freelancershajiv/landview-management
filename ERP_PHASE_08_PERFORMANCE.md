# ERP 7.0 Phase 08 — Performance and recovery

Baseline: verified Phase 07. Business D1: 8,466,432 bytes, 76 non-system tables, 137 indexes (including implicit). Identity D1: 81,920 bytes, 6 tables, 12 indexes. Both Time Travel bookmark reads succeeded. These are point-in-time observations, not quota estimates or independent backups.

Embedded bill/payment/relief/directory now use lightweight identity reads; scoped endpoints retain authoritative permissions and validation. Reports, standalone billing, invoice center and non-finance portals retain full accounting reconciliation. Existing session lock coordinates editor refresh and standalone login. No shared financial cache, speculative indexes, schema changes or Worker activation.

Recovery: securely record both D1 bookmarks and active release versions. Export both databases separately and encrypt dumps outside Git/public assets/chat; record SHA-256 and time. Rehearse in isolated SQLite/D1 without live credentials, cron, routes or WhatsApp. Verify integrity_check, foreign_key_check, row counts, allocations, receipts, ledger totals and mock authentication. Never replay notifications. Production restore requires explicit owner approval, stopped writes and a fresh backup; reconcile both databases before reopening. Worker rollback does not restore data. Preserve all historical rows.

Independent export and isolated restore rehearsal remain outstanding. Measure authenticated loading times and request counts before claiming savings. No live WhatsApp operations or test transactions.
