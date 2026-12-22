# Stage 2 — Authentication & Owner Panel

Decisions approved by the product owner: **own session system with Argon2id** (not Auth.js) and **PostgreSQL Row-Level Security = yes**.

## 1. Architecture (how the pieces connect)
```
Browser ──HTTPS──> Next.js
   │  cookie: __Host-mt_session (HttpOnly, Secure, SameSite=Lax; value = random 256-bit token)
   ▼
middleware.ts ............ CSP with per-request nonce, HSTS, X-Frame-Options, Referrer-Policy
   ▼
app/api/**/route.ts ...... route({auth, gates, csrf}, handler)       ← src/lib/api.ts
   │  1 Origin check (mutations)  2 loadSession (token → SHA-256 → DB)  3 gate check
   │  4 CSRF token (HMAC of session id)  5 zod validation  6 service call  7 AppError → JSON
   ▼
modules/identity/service.ts ... login · MFA · enrolment · password · invite · logout
modules/org/owner-service.ts .. countries · CEO invite · freeze/kill-switch · audit log · dashboard
modules/platform/freeze.ts .... assertNotFrozen() used by every mutating service
   ▼
lib/db.ts withScope(scope, tx => …)  →  set_config('app.is_global' / 'app.country_ids')   (transaction-local)
   ▼
PostgreSQL:  RLS policies (02_rls.sql) · audit_append() hash chain (03_audit.sql) · least-privilege role (01_grants.sql)
```
**Defence in depth:** UI hiding (cosmetic) → page guard `requirePage()` → API `route()` gate → service `authorize()` (RBAC + scope, default-deny) → PostgreSQL RLS (country boundary even if a query is wrong).

## 2. Login flow (state machine = `sessionGate`)
`password_change` → `mfa_enroll` → `mfa_verify` → `ok`. Every API declares which gates it accepts; an incomplete session cannot reach Owner endpoints.
* Generic `invalid_credentials` for unknown e-mail / wrong password / locked / suspended; dummy Argon2 verify equalises timing.
* 5 failures → 15 min lock; IP limit 30/10 min, e-mail limit 10/15 min (Redis in production, memory in dev/tests).
* 2FA mandatory for OWNER, COUNTRY_CEO, REGIONAL_DIRECTOR, AUDITOR, QUALITY_MANAGER, TRAINING_MANAGER and any global-scope user. TOTP (RFC 6238, own implementation verified against the RFC test vectors), replay-proof via `lastStep` compare-and-set; secret AES-256-GCM encrypted; 10 one-time recovery codes (SHA-256 hashed).
* Session is **rotated** after MFA / enrolment / password change (anti-fixation); password change revokes all other sessions. Idle 30 min, absolute 12 h, 10 min window between password and 2FA.
* Owner bootstrap only from env (`BOOTSTRAP_OWNER_*`) via `npm run db:seed`; `mustChangePassword=true`. Country CEOs are created by **invitation link** (72 h, one-time, hash stored): nobody — including the Owner — ever knows their password.

## 3. Owner panel (everything on screen is wired to the backend)
| Page | Real function |
|---|---|
| Dashboard | live counts from DB (countries, regions, restaurants, users, sessions, open corrective actions) |
| Countries | create (validated) · archive (reason required; blocked while active restaurants exist) · invite Country CEO |
| Freeze & Kill switch | Global Freeze · kill switch (revokes all non-owner sessions immediately) · per-country freeze · reason mandatory · logged |
| Audit log | paginated, tamper-evident (DB-computed hash chain) + "Verify integrity" button |
Not in this stage (and therefore **no buttons for them**): regions/restaurants (Stage 3), employees & role admin (Stage 4), global analytics (Stage 9), backup/recovery UI (Stage 10).

## 4. Database changes in this stage
`schema.prisma`: `directUrl`, `Country.frozenAt`, `TwoFactorSecret.lastStep`, new `UserInvite`.
`prisma/sql/` (run with `npm run db:harden` after `migrate`):
1. `01_grants.sql` — runtime role `academy_app`: no DDL, no BYPASSRLS; AuditLog read-only; learning/audit history tables without DELETE.
2. `02_rls.sql` — `app_country_visible()` + policies on Country, Region, Restaurant, Employment, PracticalAssessment, Inspection, CorrectiveAction, RoleAssignment, AuditLog (fail-closed when no scope is set). `User/Session/…` intentionally without RLS (login happens before a scope exists); grants are read via `auth_grants_for_user()` SECURITY DEFINER.
3. `03_audit.sql` — `audit_append()` (advisory-lock serialised, SHA-256 chain computed in SQL) and `audit_verify_chain()`.

## 5. Tests
| Suite | What it proves | Status |
|---|---|---|
| `security.test.ts` (12) | TOTP vs RFC 6238 vectors, replay, AES-GCM tamper, CSRF/origin, password policy, rate limit, session gates/expiry, RBAC country A↛B, RLS context | **14/14 pass (run here)** with `node --test` |
| `i18n.test.ts` (2) | all 56 UI keys exist in all 7 languages; RTL; fallback chain | **pass (run here)** |
| `db-isolation.test.ts` (2) | RLS blocks cross-country read/write, fail-closed, AuditLog UPDATE/DELETE/INSERT denied, tamper detected | **written, NOT run** (needs PostgreSQL) |

## 6. Run
```bash
cp .env.example .env     # fill secrets:  openssl rand -base64 32 (TOTP key) · openssl rand -base64 48 (APP_SECRET)
docker compose up -d db redis minio
npm install
npx prisma migrate dev --name init
npm run db:harden        # RLS, grants, audit chain  (MUST run before the app/seed)
npm run db:seed          # Owner from env, positions, courses, pilot questions
npm test && npm run test:db
npm run dev              # http://localhost:3000  → sign in → change password → enrol 2FA
```
After the first login, delete `BOOTSTRAP_OWNER_*` from `.env`.

## 7. Verification status (honest)
* **Verified here:** 14 unit tests (pure security/RBAC/i18n logic); all 41 `.ts` files pass a syntax parse.
* **NOT verified (sandbox had no network → no `npm install`, no TypeScript compiler, no PostgreSQL, no browser):** type-checking (`npm run typecheck`), `.tsx` files, Prisma queries, the SQL files, API routes at runtime, UI rendering, the DB integration tests. Expect a first round of compile/type errors — send me the output of `npm run typecheck` and `npm run test:db` and I will fix them.
* **Known limitations:** the enrolment page creates a fresh TOTP secret on each load (refreshing after scanning requires re-scanning); e-mail delivery of invitations is not implemented (the Owner copies the one-time link); `kk/ko/tr/ar` UI strings are machine drafts; Redis limiter is wired but untested; account-recovery for a lost authenticator without recovery codes is a manual Owner procedure (not built).
* **Security review items for you:** set a strong `APP_SECRET` / `TOTP_ENCRYPTION_KEY` and keep them out of git; put the app behind HTTPS (cookies are `Secure` in production); back up the encryption key separately from the DB.
