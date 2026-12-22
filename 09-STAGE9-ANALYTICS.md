# Stage 9 — Analytics and reminders

## What was built
**Dashboard `/learn/analytics`** (visible only to people with `analytics:read`; the server re-checks). One row per restaurant the caller may analyse:
people; training completion (completed ÷ assigned) and overdue count; test pass rate (last 90 days); valid / expiring (≤30 d) / expired certificates; practical pass rate (last 90 days); average inspection score (last 90 days); open / overdue corrective actions.
- **No fake numbers:** a figure without data is shown as "no data" (null), never 0 % or 100 %.
- **Fair ranking:** training completion is ranked only for restaurants with ≥ 3 assignments, inspections need ≥ 2; ties share a rank; small samples show "—".
- **"Needs attention" list:** overdue training and certificates that expire within 30 days or have expired, each linking to the employee.
- **CSV export** (`/api/analytics/export`) is built on the server from the same scoped data; cells that start with `= + - @` are neutralised against spreadsheet-formula injection.

**Employee view `/learn/analytics/employees/[id]`** — assignments (with derived OVERDUE), test attempts, certificates, practical results. Allowed for the person themself or a role with `analytics:read` over that employee's restaurant; anyone else gets 404.

**Reminders** (`npm run reminders`, `scripts/run-reminders.ts`) — a daily job, **not an HTTP endpoint** (nothing on the internet can trigger it). Creates in-app notifications: certificate expiring ≤ 30 days (once per expiry date), course due ≤ 3 days (once), course overdue (weekly), corrective action overdue (weekly, to assignee and restaurant directors). Every item has a dedupe key, so running it twice creates nothing new. It does not modify learning or audit data.
Example cron: `0 6 * * * cd /app && npm run reminders >> /var/log/academy-reminders.log 2>&1`.

## Done
Pure rules (`src/lib/analytics`: pct, rankRows, certState, csvCell, weekKey), services, API, pages, 27 new UI keys × 7 languages, integration test. `npm test` → 61 pass, 0 fail.

## NOT done
- No charts/trends over time (tables and totals only); the window is fixed at 90 days; no date-range or region/country drill-down controls in the UI (the service accepts country/region/restaurant filters).
- No country-level or global roll-up page; the Owner sees the same restaurant table.
- Overdue assignments are *derived* (due date passed), the stored status is not flipped to OVERDUE.
- Reminders are in-app only (no email/push); reminder time zones are not per-user.
- No ranking of individual employees (deliberately — only restaurants, with sample-size limits).

## NOT verified (no PostgreSQL / Prisma engine / browser in the build sandbox)
`db-analytics.test.ts` was never executed (including its expectation about `groupBy` and JSON notification payloads); pages were never rendered; `tsc` only shows cascade errors from the missing generated Prisma client.
Run: `npm install && npx prisma migrate dev --name stage9 && npm run db:harden && npm run typecheck && npm test && npm run test:db && npm run reminders`.
