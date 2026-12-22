# Deploying on Vercel + Neon (v0.10.2)

## Why Prisma said P1013
`P1013 The scheme is not recognized in database URL` = the URL variable is empty or does not start with `postgresql://`.
Typical causes: the variable is missing (the project reads `DIRECT_URL`, while Neon's Vercel integration creates `DATABASE_URL` and `DATABASE_URL_UNPOOLED`), the value was pasted with quotes, as `psql '...'`, or as `NAME=...`.
`scripts/vercel-setup.mjs` (run by `vercel.json` before `next build`) now maps the Neon names, cleans the value and prints a clear message if it is still wrong.

## Environment variables (Vercel → Project → Settings → Environment Variables, scope: Production)
| Name | Value |
|---|---|
| `DATABASE_URL_UNPOOLED` or `DIRECT_URL` | Neon integration sets the first one. Owner role, **direct** (non-pooled) host. Used only at build time. |
| `APP_DB_PASSWORD` | You choose: 16+ chars, only letters, digits, `_` `-`. Becomes the password of the restricted role `academy_app`. |
| `APP_DATABASE_URL` | `postgresql://academy_app:<APP_DB_PASSWORD>@<neon POOLED host (contains -pooler)>/<dbname>?sslmode=require` |
| `APP_SECRET` | 64+ random chars (`openssl rand -hex 48`) |
| `TOTP_ENCRYPTION_KEY` | `openssl rand -base64 32` |
| `APP_ORIGIN` | `https://<your-domain>.vercel.app` (no trailing slash) |
| `BOOTSTRAP_OWNER_USERNAME` | `shams_surasi` |
| `BOOTSTRAP_OWNER_PASSWORD` | 14+ chars, your own passphrase. **Delete it after the first successful deploy.** |

Optional: `REDIS_URL` (without it the login rate limiter works in memory only, which is weak on serverless), `S3_*` (photo evidence upload).

## What the build does (production deployments only; previews never touch the database)
generate Prisma client → create/refresh role `academy_app` → `prisma db push` (tables) → apply `prisma/sql/01..04` (grants, row-level security, audit chain, invariants) → seed positions + Owner.
Every step can be repeated safely. `db push` refuses destructive changes.

## After the first deploy
1. Open the site, sign in as `shams_surasi`, change the password, enrol 2FA, save the recovery codes.
2. Remove `BOOTSTRAP_OWNER_PASSWORD` from Vercel and redeploy.
3. Optional content: with `DIRECT_URL` in your local `.env`: `npm run content:import`, `npm run questions:import`.

## Limits on Vercel
* If `APP_DATABASE_URL` is missing the app runs as the table owner, which **bypasses Row-Level Security**; the log then shows a `[security]` error. Do not go live like that.
* `npm run reminders` (daily) is not scheduled automatically: add a Vercel Cron or a GitHub Action later.
* Not verified here: the build on Vercel/Neon itself (this sandbox cannot reach them).
