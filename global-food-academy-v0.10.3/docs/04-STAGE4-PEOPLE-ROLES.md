# Stage 4 — Employees & Roles

> Builds on Stages 2–3. **None of the code has yet been compiled or run against PostgreSQL** (sandbox without network). 29 pure-logic unit tests pass here; everything touching the database is covered by integration tests that you must run.

## 1. What this stage adds
* People directory (search, filters by restaurant/status, pagination) and person page.
* **Invitation-based onboarding** for restaurant employees and for managers/specialists (nobody ever sees a password; link valid 72 h, shown once, only its hash is stored).
* Employment lifecycle: hire, **change position**, **transfer** between restaurants, **terminate**, **rehire** — every step kept as history (`Employment` rows are never deleted or overwritten).
* Role administration: promote/demote restaurant roles, grant/revoke Regional Director and functional roles (Content Author/Reviewer, Training/Quality Manager, Auditor).
* Account administration: suspend/reactivate, new invitation link, unlock, **reset 2FA** (closes the Stage 2 "lost authenticator" gap).
* Position → course auto-assignment hook (`ProgramTemplate`): runs at hire / position change / transfer; Stage 5 supplies the courses.

## 2. The role-assignment rules (`src/lib/rbac/roles.ts`, unit-tested)
| Actor | May grant / manage | Within |
|---|---|---|
| Owner | Country CEO, Regional Director, Restaurant Director, Shift Manager, Staff, all functional roles | everywhere |
| Country CEO | Regional Director, Restaurant Director, Shift Manager, Staff, all functional roles | own country |
| Regional Director | Restaurant Director, Shift Manager, Staff | restaurants of own region |
| Restaurant Director | Shift Manager, Staff | own restaurant |
| Shift Manager, Staff, functional roles | nothing | – |
Invariants:
1. **No privilege escalation** — nobody can grant a role at or above their own level; **OWNER can never be granted through the app** (also blocked by a DB trigger for the runtime role).
2. **Manage = outrank everything the person holds.** To suspend/transfer/terminate/reset 2FA/change roles of X, the actor must be able to *grant* every role X holds, at the scope X holds it (read without RLS, so hidden extra grants such as a country-level Auditor role block the action).
3. **No self-service**: nobody can modify their own access (`self_modification`).
4. A person has **one active employment** (DB unique partial index) and **one restaurant-level role** at a time.
5. A person without any remaining role/employment is **archived** automatically on termination; sessions are revoked at once; history stays.
6. Visibility = row filters (`restaurantWhere`, `roleAssignmentWhere`) + RLS. `User` has no RLS, so users are *only ever read through ids obtained from scoped Employment/RoleAssignment queries*; `passwordHash` is never selected.
7. Foreign people are reported as **404**, not 403.
8. Every action writes `before/after` + reason into the tamper-evident audit chain in the same transaction.

## 3. Files
```
src/lib/rbac/roles.ts                 grant matrix · canGrantRole · canManageUser · grantableRoles  (pure)
src/lib/rbac/scope.ts                 + roleAssignmentWhere
src/modules/people/people-service.ts  invite · transfer · position · terminate · rehire · suspend · unlock · reset-MFA · roles · list · detail · form options
src/app/api/people/**                 GET/POST /api/people · GET /api/people/:id · POST /api/people/:id/:action
src/app/people/**                     list + add form · person page with action panels
src/components/people-client.tsx      all forms (each button calls a real endpoint)
src/lib/i18n/labels.ts                role / position labels in 7 languages
prisma/sql/04_invariants.sql          one active employment · date check · role-scope check · employment-country trigger · no-OWNER trigger
```
API actions: `transfer · position · terminate · rehire · suspend · role · resend-invite · unlock · reset-mfa`.
74 new UI strings × 7 languages (roles, positions, people screens, 4 new error messages); a test guarantees every error code in the source has a translation.

## 4. Tests
| Suite | Status |
|---|---|
| `roles.test.ts` (9): OWNER ungrantable, no escalation, scope containment, functional roles, incomplete scope, manageability incl. hidden grants, scope keys, visibility filter | **pass (run here)** |
| `org.test.ts`, `i18n.test.ts`, `security.test.ts` | **pass (run here)** — total **29/29** |
| `db-people.test.ts` (1 large scenario): invite + auto-assigned course, duplicate e-mail, hierarchy refusals, invisible foreign restaurant, self-modification, suspend → sessions revoked, promote/demote, position change, transfer (role follows, revoked key re-activated), 2FA reset, terminate → archived, rehire, **DB invariants** (second active employment, wrong country, runtime role creating OWNER), audit chain intact | **written, NOT run** |
| `db-org.test.ts`, `db-isolation.test.ts` (Stages 2–3) | written, NOT run |

## 5. Run
```bash
npm test                      # 29 unit tests, no DB
npm run db:harden             # now also applies 04_invariants.sql
npm run test:db               # 3 integration files — needs DIRECT_URL + DATABASE_URL
npm run typecheck
```
Manual path: Owner → invite Country CEO (Stage 2) → CEO adds a Regional Director (People → Add → Manager) → RD adds a Restaurant Director → Restaurant Director adds Staff → open the person: change position / transfer / terminate / rehire; try the same actions as a lower role and watch them be refused.

## 6. Known gaps (honest)
* Not compiled / not run (see top). A bug found by reading while writing: termination originally counted remaining roles on a second connection; fixed to count inside the transaction — an example of the class of bug the DB tests are there to catch.
* **Rehire visibility:** a former employee whose only history is at a restaurant the actor cannot see is a 404 for that actor — rehiring across regions has to be done by a role that sees the history (CEO/Owner). Deliberate (privacy), may need a "transfer request" flow later.
* People list loads the visible id set into memory before paging (fine up to ~10⁴ people per scope; SQL-level pagination is a Stage 9 optimisation).
* No bulk import (CSV) yet, no e-mail delivery of invite links, no photo/ID documents, no payroll data (out of scope).
* Certificates / training history on the person page arrive with Stages 5–6.
