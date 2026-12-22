# Running the platform and what was verified (v0.9.1)

## Run locally
1. `copy .env.example .env`, fill it in (see README). Use `localhost` instead of `db`/`redis`/`minio` when the app runs on your computer.
2. `docker compose up -d db redis minio` · `npm install`
3. `npx prisma migrate dev --name init` · `npm run db:harden`
4. `npm run db:seed` (creates the Owner from `BOOTSTRAP_OWNER_*`; then delete the password from `.env`)
5. `npm run content:import` (183 lessons as drafts) · `npm run questions:import`
6. `npm run dev` → http://localhost:3000. First login forces a new password, then 2FA enrolment.
7. Create the bucket named in `S3_BUCKET` in the MinIO console (http://localhost:9001), otherwise uploads fail.
Daily job: `npm run reminders`.

## What was actually run (PostgreSQL 16 + Next.js 15 dev/build, headless Chromium)
- All SQL hardening files applied to a real database without errors (grants, RLS, audit chain, triggers).
- **All 9 integration test files pass** against the restricted `academy_app` role: isolation (2), org, people, academy, quiz, practical, inspection, analytics.
- `tsc --noEmit`: 0 errors. `next build`: succeeds. `npm test`: 61 pass.
- In a browser: login → forced password change → 2FA enrolment (real TOTP) → recovery codes → Owner panel; 22 pages open with HTTP 200; a standard and a checklist were created through the UI under the runtime role.

## Defects found by actually running it (all fixed in 0.9.1)
1. **Audit hash chain always reported "broken"** — `createdAt` is stored with millisecond precision but the hash used microseconds. (`03_audit.sql`)
2. **`next build`/dev crashed** — argon2/ioredis were bundled; instrumentation pulled Node-only code into the Edge bundle. (`next.config.mjs`, `instrumentation*.ts`)
3. **Route handler type did not match Next's expected signature** — would have failed `next build`. (`lib/api.ts`)
4. **Practical re-evaluation failed with "permission denied"** (DELETE revoked) — now allowed while ASSIGNED and locked by trigger once decided. (`01_grants.sql`, `04_invariants.sql`)
5. **Manual import silently skipped 5 courses (81 of 183 lessons)** because `db:seed` creates empty courses with the same slugs. (`scripts/import-manual.ts`)
6. **`/studio/practical/new` and `/studio/checklists/new` returned 500** — client helper called from a server component.
7. Invalid HTML `pattern` regex on code fields; benign hydration warning from the CSP-nonce script.
Test-only mistakes were also corrected (quiz test without `countryId`, CSV assertion).

## Still NOT verified
- File upload (needs MinIO/S3), emailing invites, Redis rate limiter, Docker image build, TLS/reverse proxy.
- Pages for non-Owner roles were not clicked through (their service logic is covered by the integration tests).
- Mobile layout, Arabic RTL rendering, dark mode were not inspected visually.
- Prisma was run here with the driver-adapter engine (no binary downloads were possible); on your machine the normal engine is used, which is the standard setup but was not exercised here.

## Demo data (v0.9.2)
`npm run demo:seed` (after `db:seed`, `import:manual`, `import:questions`) creates a demo country UZ / Tashkent / restaurant UZ-TSH01,
users author/reviewer/quality/ceo/director/manager/staff/staff2/staff3 (login = username, no domain) (password in `scripts/demo-seed.ts`; DEMO ONLY, never run in production),
published courses, a quiz, standards, a practical template and an inspection with corrective actions.
Fix in 0.9.2: global-scope users who are not OWNER (author, reviewer) were redirected to /owner and got "forbidden".


## Login by username (v0.10.0)
* Sign-in is by **username + password** (no e-mail). Username: 3-40 chars, `a-z 0-9 . _ -`, stored lowercase, unique.
* First Owner: set `BOOTSTRAP_OWNER_USERNAME=shams_surasi` and a long `BOOTSTRAP_OWNER_PASSWORD` in `.env`, run `npm run db:seed`, then delete the password from `.env`.
  The password is deliberately **not** in the source code. A 4-digit password is rejected by the 14-character policy.
* The Owner still must change the password and enrol 2FA at first login (security rules from the master prompt are unchanged).
* Existing database: `ALTER TABLE "User" RENAME COLUMN email TO username; ALTER TABLE "LoginAttempt" RENAME COLUMN email TO username;` (fresh installs need nothing).
* Known test flakiness (not a product bug): `db-people` picks a 1-in-26 country code and can collide with leftovers of earlier runs; re-run it.

* v0.10.1: the deprecated `"prisma"` key in package.json was moved to `prisma.config.ts` (https://pris.ly/prisma-config); `.env` is loaded there.
