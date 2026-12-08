# Backups and "what if a deploy goes bad" (one page)

I cannot see your Supabase or Vercel dashboards, so tick these yourself. Key rotation is in `KEY_ROTATION_CHECKLIST.md`.

## Backups
- [ ] Supabase -> Database -> Backups: daily backups are ON, or take a manual dump weekly.
- [ ] **Restore test:** restore the latest backup into a throwaway project and check accounts, messages and files appear. A backup you have never restored is a hope, not a backup.
- [ ] Uploaded files (Storage) are not in the database backup: copy them somewhere else at least monthly.
- [ ] Keep the files in `security/` with the backup so the schema can be rebuilt.

## If a deploy goes bad
1. Vercel -> Deployments -> choose the last good one -> **Promote to Production** (instant, no rebuild).
2. Open `/api/health`: it should return `{"ok":true}`.
3. Vercel -> Logs: look for runtime errors and `[csp-report]` lines from the bad deploy.
4. Roll the code back first. Do not change the database to fix a code problem.
5. `security/03_portal_housekeeping.sql` only adds indexes, renames one function and adds a clean-up function, so it is not the cause of a page problem.

## Preview before live
- [ ] Push to a branch: Vercel gives a private preview address. Check login (every method), Messages, Files and Assignments on a phone there, then merge.

## Alerts (free)
- [ ] Vercel -> Observability/Alerts: alert on error-rate rise and on failed `/api/health`.
- [ ] Optional: a free uptime monitor pinging `/api/health` every 5 minutes, emailing only you.
