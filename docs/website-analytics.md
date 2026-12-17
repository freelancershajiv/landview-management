# LAND VIEW Website Analytics

Management dashboard: `/admin/website-analytics` (admin and manager only).

Collection is consent-based on public website pages only. Visitors may decline or change their preference; DNT and GPC are respected. The first-party service uses a separate Cloudflare D1 database with daily aggregate counters for views, coarse country, device category, referrer category and engagement. It stores no raw IPs, personal identities, private ERP activity or form contents. Counts are events, not unique visitors. Data is retained for 90 days.

Production requests authenticate to the isolated Worker via Vercel OIDC. Failed deliveries produce status-only diagnostics without credentials or visitor data. Verify an opted-in public visit against the D1 aggregate before declaring production collection healthy.
