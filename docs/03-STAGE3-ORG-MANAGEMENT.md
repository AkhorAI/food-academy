# Stage 3 — Country, Region & Restaurant Management

> Builds on Stage 2. **Stage 2 itself has still not been run against a real database/compiler** (see its verification section) — run those checks first; everything below inherits that risk.

## 1. What this stage adds
Hierarchy `Country → Region → Restaurant` with full lifecycle (create, edit, move, archive, restore), a scoped **Organization** area for Owner / Country CEO / Regional Director, per-record change history and audit.

| Capability | Owner | Country CEO | Regional Director | Restaurant Director / Shift Manager |
|---|---|---|---|---|
| Create / archive country, edit country settings (name, languages, time zone) | ✔ | – | – | – |
| Create / rename / archive / restore **region** | ✔ | ✔ (own country) | – | – |
| Create / edit / archive / restore **restaurant** | ✔ | ✔ (own country) | ✔ (own region) | – (read-only) |
| Move restaurant between regions | ✔ | ✔ (same country) | only if they hold both regions | – |
| View tree & details | all | own country | own region | own restaurant |
Everything is decided by `can()` (default deny) on the **server**; the UI merely hides what you cannot do.

## 2. Business rules enforced in the service layer (`org-service.ts`)
1. **Nothing is deleted.** Archive/restore only, with a mandatory reason (≥10 chars) written to the audit chain.
2. A region cannot be archived while it has active restaurants; a restaurant cannot be archived while it has active employees (so training history is never orphaned) → `*_has_active_*` (409). Restoring a restaurant requires its region to be active.
3. Restaurant code is globally unique, uppercase, must start with the country ISO code (`UZ-TAS01`), 2–12 alphanumerics after the dash.
4. Region names are unique inside a country; names are Unicode-normalised, whitespace-collapsed, `< >` and control characters rejected.
5. Writes into an archived country/region are refused; **country freeze** and **global freeze** (Stage 2) block every non-owner mutation (`assertNotFrozen`).
6. Moving a restaurant never crosses countries and needs `restaurant:manage` on source *and* target region.
7. Foreign records are reported as **404, not 403** (PostgreSQL RLS hides other countries; region/restaurant filters hide siblings), so existence is not leaked.
8. Every mutation writes `before`/`after` into the tamper-evident `AuditLog` in the **same transaction** as the change.

## 3. Files
```
src/modules/org/validators.ts      pure validation (unit-tested)
src/modules/org/org-service.ts     tree/detail reads · country settings · region & restaurant CRUD
src/lib/rbac/scope.ts              restaurantWhere / regionWhere  (grants → Prisma filters, fail-closed)
src/lib/rbac/permissions.ts        + hasAnyScope, canMoveRestaurant
src/app/api/org/**                 tree · countries/[id] · regions[/id][/archive] · restaurants[/id][/archive]
src/app/org/**                     tree page · country page · restaurant page (+ layout)
src/components/org-client.tsx      forms (create, rename, edit, archive/restore with reason, country settings)
src/lib/i18n/errors.ts             API error code → translated message (all 7 languages) + ErrorProvider
```
Also changed: `lib/page.ts` (`requirePage("org")`, role-based landing: Owner → /owner, CEO/RD → /org), 38 new UI strings × 7 languages, `ui.tsx` shows translated server errors for **all** forms (including Stage 2 forms).

## 4. API (all require a fully authenticated session; mutations require Origin + CSRF)
`GET /api/org/tree` · `GET|PUT /api/org/countries/:id` · `POST /api/org/regions` · `PUT /api/org/regions/:id` · `POST /api/org/regions/:id/archive {archive,reason}` · `POST /api/org/restaurants` · `GET|PUT /api/org/restaurants/:id` · `POST /api/org/restaurants/:id/archive {archive,reason}`

## 5. Tests
| Suite | Covers | Status |
|---|---|---|
| `org.test.ts` (5) | row filters (global/country/region/restaurant, fail-closed, OR of grants), permission matrix above, move rules, validators | **pass (run here)** |
| `i18n.test.ts` (3) | all UI keys in 7 languages; **every `AppError` code in the source has a translated message** | **pass (run here)** |
| `security.test.ts` (12) | Stage 2 security primitives | **pass (run here)** |
| `db-org.test.ts` (1, large) | real DB: CEO A cannot touch B (403/404), RD limited to own region, duplicates, wrong code prefix, archive blockers (restaurants/employees), restore rules, country freeze, audit entries present, **audit chain intact** | **written, NOT run** — needs PostgreSQL |
| `db-isolation.test.ts` (2) | RLS + append-only audit (Stage 2) | **written, NOT run** |
Total run here: **20/20 pass**.

## 6. Run
```bash
npm test                 # 20 unit tests, no database needed
npm run test:db          # needs DIRECT_URL + DATABASE_URL (after migrate + db:harden + seed)
npm run typecheck
```
Manual smoke path: sign in as Owner → Countries → create `UZ` → invite a Country CEO → open the invite link in a private window, set password, enrol 2FA → CEO lands on **Organization** → create a region → create restaurant `UZ-TAS01` → archive attempts show the blockers.

## 7. Not done / limitations (honest)
* **Not compiled, not run against PostgreSQL, UI never rendered** (sandbox: no network/browser). Expect type or runtime fixes after `npm run typecheck` and `npm run test:db`.
* No UI yet to appoint **Regional Directors / Restaurant Directors / staff** — that is Stage 4 (roles & employees). Until then "active employees" shows 0 and the RD/Restaurant-Director paths are exercised only by unit/DB tests with synthetic grants.
* Restaurant list has no search/pagination yet (fine up to a few hundred restaurants per country; Stage 9 adds filters with analytics).
* Country *creation/archiving* stays in the Owner panel (Stage 2); the Organization area edits settings, regions and restaurants.
* Time-zone field is validated through `Intl`, free text (no picker).
