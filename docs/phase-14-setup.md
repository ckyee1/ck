# Phase 14: ops hardening

Migration `20261203000019_restore_drill.sql` (applied), `alert-send` v4. Test: the Phase 14 block at the end of `supabase/tests/alerts.sql` (passes, rolled back).

## Smaller first load
Pages now load on demand. The first download dropped from 579 KB to 500 KB (146 KB gzipped); each page is its own file. The rest is React, Supabase and the router, which every screen needs.

## Restore test record
Supabase does not expose backup status to SQL, so the app cannot measure backup age. Instead:
1. Supabase dashboard → Database → Backups: restore a backup into a scratch project.
2. In the scratch project check that row counts look right, and open one proof and one media file.
3. Admin → System health → Backup → **Record restore test** (add a note, e.g. which backup).

The card then shows the date. If the last test is over 90 days old, the alert **Restore test overdue** appears and is emailed. No alert fires before the first test is recorded.

## Error tracking (Sentry), optional
Off unless you set `VITE_SENTRY_DSN` in Netlify (Site settings → Environment variables), then redeploy. Create a Browser JavaScript project in Sentry to get the DSN.
- Breadcrumbs are disabled on purpose: request URLs and console text can hold customer data.
- Source maps are not uploaded, so stack traces are minified.

## Limits
- Backup age and backup failures are not detected, only an old or missing restore test.
- No uptime ping. A database or Supabase outage sends no alert. Add an external ping (for example UptimeRobot) on the `wa-webhook` URL.
- Sentry was not tested; it needs your DSN.
