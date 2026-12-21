# Stage 7 — QSC, Practical training, Standards Hub

## What was built
**Standards Hub** — `Standard` + `StandardVersion` with the same workflow as lessons (DRAFT → IN_REVIEW → APPROVED → PUBLISHED → ARCHIVED, four-eyes: the author cannot approve).
- A version needs an **effective date** before publishing. The version "in force" is the highest PUBLISHED one whose date has arrived; a newer version published later archives the previous one (`effectiveTo`).
- Readers see the version in force and are told about an upcoming one. Each person confirms reading (`StandardAck`); confirmation is per version, so a new version must be confirmed again.
- Distribution report per restaurant (who confirmed), limited to the caller's scope.
- Publishing notifies the employees of the country (`NEW_STANDARD`).
- The editor is the same component as the lesson editor (`base="/api/standards/versions"`).

**Practical training** — template (criteria, max score, *critical* flag, pass %, photo proof) with the same four-eyes workflow.
- Assessment: ASSIGNED → trainer `evaluate` (all criteria, integer scores, ≥1 photo when required) → SUBMITTED → manager `decide`.
- **The outcome is computed, never typed in:** critical criterion needs full marks; non-critical counts as passed at ≥50 %; overall pass = no critical failure and score ≥ template pass %.
- Trainer ≠ employee; approver ≠ trainer/employee. SEND_BACK needs a reason. FAILED → `startRetraining` creates attempt n+1.
- Photo proof must be an IMAGE uploaded by the trainer, in the same country (or global).

**QSC overview** (`/learn/qsc`) — per Quality / Service / Cleanliness: lessons, tests (best result) and practical, side by side. No data → "—", nothing estimated.
**Notifications** (`/learn/notifications`) — own rows only; mark all as read.

## Pages
Learner: `/learn/standards`, `/learn/standards/[id]`, `/learn/practical`, `/learn/practical/[id]`, `/learn/qsc`, `/learn/notifications`.
Studio: `/studio/standards`, `/studio/standards/[id]`, `/studio/practical`, `/studio/practical/new`, `/studio/practical/[id]`.

## Done
- Schema delta (PracticalTemplate fields, StandardVersion.authorId, StandardAck), services, API routes, UI, 56 UI keys × 7 languages.
- Unit tests: `npm test` → 53 pass (practical scoring/roles/transitions: 4).
- Integration test `src/tests/db-practical.test.ts` written.

## NOT done
- Importing the manual's checklists as standards / practical templates (needs content review first).
- Standards text only in languages that someone has entered; no machine translation.
- No email/push delivery of notifications (in-app only).
- No expiry-reminder notifications (Stage 9).

## NOT verified (no PostgreSQL / Prisma engine / browser in the build sandbox)
Run locally: `npm install && npx prisma migrate dev --name stage7 && npm run db:harden && npm run typecheck && npm test && npm run test:db`.
- `db-practical.test.ts` has never been executed. Its expected error codes are from reading the code, so a mismatch there may be a test mistake, not a bug.
- All new `.tsx` pages/components were type-checked only partially (Prisma client missing) and never rendered.
- RLS for the new tables (PracticalAssessment, StandardAck, Notification) is covered by existing generic policies — confirm with `test:db`.
