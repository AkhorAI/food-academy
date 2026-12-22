# Stage 8 — Audit, inspections and Corrective Actions

## What was built
**Checklists (templates)** — `ChecklistTemplate` + items with: max score, *severity if failed* (MINOR / MAJOR / CRITICAL), *mandatory control* flag, per-language text and guidance; pass mark (default 90 %), "photo proof on failure". Types: daily, opening, closing, kitchen, food safety, QSC audit, equipment. Workflow DRAFT → IN_REVIEW → APPROVED → PUBLISHED with four-eyes (the author cannot approve). Authoring needs `standard:write`, approval/publishing `standard:approve`.

**Inspections** — an inspector (`inspection:perform`: Shift manager, Auditor, Owner) starts a published checklist in a restaurant of their scope (an open inspection is resumed, not duplicated). Every item is answered once: PASS / FAIL / N/A. A FAIL needs a note and (by template setting) at least one photo, uploaded by the inspector, in the same country. A responsible person (must work in that restaurant) can be named per failure.
- **Scoring is done on the server.** PASS earns the item's score, FAIL 0, N/A is left out. The inspection passes only if: no mandatory control failed, no CRITICAL item failed, and score ≥ pass mark. Nothing can be typed in as "passed".
- **Corrective Actions are created automatically** for every FAIL, with a deadline by severity (CRITICAL 1 day, MAJOR 3, MINOR 7). Directors and responsible people get an `AUDIT_FINDING` notification.
- A completed/cancelled inspection and its answers are immutable (DB trigger `inspection_lock_guard`).

**Corrective Actions** — OPEN → IN_PROGRESS → RESOLVED → VERIFIED. The assignee (or a manager with `corrective:manage`) starts and resolves (a written note is required). A manager verifies or sends it back (reason required). **Four-eyes:** the verifier can be neither the person who fixed it nor the assignee. OVERDUE is derived from the deadline, not a stale column. A VERIFIED action is final (DB trigger `corrective_guard`).

## Pages
Learner/staff area: `/learn/inspections`, `/learn/inspections/[id]`, `/learn/corrective`.
Studio: `/studio/checklists`, `/studio/checklists/new`, `/studio/checklists/[id]`.
API: `/api/inspections*`, `/api/inspections/templates*`, `/api/inspections/people/[restaurantId]`, `/api/corrective*`.

## Done
Schema delta (ChecklistTemplate: createdById/passPct/evidenceOnFail + translations table; CorrectiveAction: resolvedById/resolutionNote/reopenReason), pure rules (`src/lib/inspection`), service, API, UI, 49 new UI keys × 7 languages, SQL triggers, unit tests (3), integration test.
`npm test` → 56 pass, 0 fail.

## NOT done
- Photo proof is attached to inspection findings only; there is **no photo on the fix** (resolution is a text note).
- No scheduled inspections / reminders ("daily checklist not done"), no recurring assignment — Stage 9.
- No import of the manual's checklists as templates (needs content review).
- No trend/ranking views of inspection scores — Stage 9.
- No email/push for findings (in-app only). Corrective deadlines are not editable after creation.
- An inspector may inspect the restaurant where he works (needed for daily checklists); no "independent audit" rule yet.

## NOT verified (no PostgreSQL / Prisma engine / browser in the build sandbox)
`db-inspection.test.ts` and the new triggers were never executed; the pages were never rendered; `tsc` still reports only the cascade errors caused by the missing generated Prisma client.
Run: `npm install && npx prisma migrate dev --name stage8 && npm run db:harden && npm run typecheck && npm test && npm run test:db`.
