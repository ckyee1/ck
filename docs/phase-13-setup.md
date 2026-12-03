# Phase 13: alert gaps

Migration `20261203000018_alert_gaps.sql` (applied), `alert-send` v3. Tests: the Phase 13 block at the end of `supabase/tests/alerts.sql` (passes, rolled back).

| Gap | What changed |
|---|---|
| Holidays | Admin → System health → Holidays: add a date and name. The silent-webhook alert does not fire on those dates. Table `alert_holidays`, admin only. |
| Working hours editable | Same page: tick days, set From and To (Malaysia time), Save hours. Replaces the SQL-only change from Phase 12. |
| Failed scheduled purge call | New alert **Scheduled purge call failed**. After each scheduled purge call, the HTTP result is copied into the setting `purge_last_request` (pg_net keeps results only a few hours). Status 400 or higher, a timeout or a network error raises the alert. It clears after the next scheduled run succeeds. |

## Notes
- **No holidays are pre-filled.** Malaysian public holidays differ by state and several dates move each year. Add the ones that matter to you each year.
- Past holidays are hidden from the list but kept in the table.
- A purge call that is refused because `PURGE_CRON_SECRET` is missing or wrong now shows up here instead of failing quietly. The fix is in `phase-10-setup.md`.
- If a purge call never gets a response before pg_net clears it, the alert stays off. That case is the existing "Automatic purge not running" alert (no purge in 36 h while old messages remain).

## Limits
- The purge-call alert covers only the scheduled run, not a manual purge.
- Holidays are per date for the whole company, not per state.
