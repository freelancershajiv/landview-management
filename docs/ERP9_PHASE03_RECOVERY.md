# LAND VIEW ERP 9.0 — Phase 03 recovery operations

This is **operator-run offline tooling**, not an ERP endpoint, Worker, cron, or automatic restore. PR #277 documented Time Travel and recovery readiness; it did not certify independent exports. Keep automation paused. Never attach the rehearsal to a production service or restore over production.

## Observed inventory (19 Dec 2026, Asia/Dhaka)

- Billing, identity and visitor analytics production D1: Time Travel bookmark requests succeeded; table names inspected without reading business rows.
- Existing private `landview-backups` R2 bucket: managed public URL disabled, no custom domains, no object lock rules. 73 JSON objects (88,998,661 bytes), all under the 14 Dec emergency prefix. Contents, completeness, encryption and recoverability were not verified. Do not delete or replace them.
- Site-visit media: 159 objects (39,276,962 bytes); WhatsApp state bucket: 0 objects during inventory. R2 does not imply backup completeness.
- No independent backup or live-data restore was performed as part of this source change. This release provides a qualified operator tool. Live data must remain private.

## Prerequisites and execution

Run from a trusted, dedicated operator workstation outside any public web root or synced/source repository. Node 22+ and Python 3 (stdlib only). Provide an appropriately scoped Cloudflare token (D1 export/read and R2 object read for the correct account; never grant restore/delete) and account ID through environment variables `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Confirm current permissions with the Cloudflare dashboard. Generate a **unique 256-bit key**, stored in an approved offline password vault, set `LANDVIEW_BACKUP_KEY_HEX` in the local process environment via the vault. Never paste the key, token, dump, signed URL or identity records into chat, Git, CI, logs or tickets. Keep a separate protected recovery-key copy. A missing key makes archives unrecoverable.

```sh
node scripts/erp9-recovery.mjs backup /secure-backups/landview-2026-12-19
node scripts/erp9-recovery.mjs verify /secure-backups/landview-2026-12-19
# Optional: creates private, unencrypted Excel-readable UTF-8 CSV files for selected financial tables.
node scripts/erp9-recovery.mjs csv /secure-backups/landview-2026-12-19 /secure-review/landview-2026-12-19
```

Parent directories must exist outside repository; target directories must be new for writes. Use separate storage/account or offline disk for the encrypted backup, not production media. Export retains source database bookmarks, all exported SQL and object contents, original object keys, metadata and sizes. Each payload is independently AES-256-GCM encrypted with unique random IV and authenticated label; encrypted manifest records SHA-256 and SQL replay row counts and financial sums. R2 size/ETag checks prevent accepting a changed object during read; pagination fails closed on missing continuation. No upload to production, no live writes, no credential printing. Signed download is HTTPS to Cloudflare R2 only and never receives the API token; fail closed if provider URL changes. 128 MiB per object/dump cap; fail rather than truncate. Copy the completed archive to a second protected storage location and verify both copies independently. A missing manifest means incomplete backup; keep private and do not certify.

## Recovery rehearsal and verification

Verification decrypts each payload, checks SHA-256 and length, requires all three databases and both media inventories, then replays each SQL dump into a fresh in-memory SQLite database without network or production credentials. SQLite authorizer bars ATTACH/DETACH and extension loading. Integrity check must pass; foreign-key violations are reported rather than repaired, and nonzero violations return exit 2. Counts and financial sum/invalid-value controls must match the initial offline replay. CSV is optional, only generated after verification, with formula-injection protections; it is not a restore format.

D1 exports and R2 listings are taken at differing times. This is not a globally atomic snapshot; compare bookmarks, timing, row counts and finance controls with approved source reports during a controlled quiet period before certifying a recoverable production backup. R2 enumeration cannot detect every concurrent write; schedule a quiet window and confirm an independent inventory. Historical violations may require review; never alter archived data to make a check pass. Test authentication and document references only in an isolated sanitized environment, invalidate copied sessions, and keep all WhatsApp jobs/cron/routes disabled. Do not use authentication rows from a live dump in a connected test application. SQLite replay is not a D1 platform restoration: a future isolated D1 import must use a dedicated unbound resource with explicitly verified target and scoped authorization, never production. No claim of RPO/RTO until measured on real snapshots.

## CI and release

CI uses synthetic fixtures only, without Cloudflare credentials. Mandatory tests cover three-database completeness, encryption tamper/key failures, offline restore and financial totals, R2 size/inventory handling, and Excel formula protection. A green pipeline verifies tooling, not actual live backup completion. The operations owner must execute and record the first independent encrypted backup and isolated live-snapshot rehearsal before phase certification. Existing UI, permissions, manual reminders and financial records are unchanged.
