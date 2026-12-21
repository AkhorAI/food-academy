# Mom's Touch Academy & Standards Hub — Stage 1: Architecture & Database

> Status: **Stage 1 deliverable (design + schema + seed content). Not yet runnable as an app** — Stages 2+ add the Next.js code. Nothing here has been executed against a real PostgreSQL instance (see "Verification status").

## 1. Architectural style
Modular monolith (single Next.js deployment, strict internal module boundaries). Each module owns its tables and exposes only a service interface:

| Module | Owns | Stage |
|---|---|---|
| `identity` | User, Session, TwoFactor, RoleAssignment, LoginAttempt | 2 |
| `org` | Country, Region, Restaurant, Position, Employment | 3–4 |
| `content` | Course, Module, Lesson(+Version), MediaAsset, translations | 5 |
| `assessment` | Question bank, Quiz, QuizAttempt, Certificate, Practical* | 6 |
| `standards` | Standard(+Version, Approval), QSC content | 7 |
| `audit` | ChecklistTemplate, Inspection, CorrectiveAction | 8 |
| `analytics` | read models / materialised views, KPI, rankings | 9 |
| `platform` | AuditLog, Notification, SystemControl (freeze), i18n | all |

Rule: a module never reads another module's tables directly — only via its service. Later extraction into services is therefore possible without a rewrite.

## 2. Planned folder structure
```
src/
  app/                  # Next.js App Router: (auth), (owner), (academy), (standards), (audit), api/
  modules/<module>/     # service.ts, repo.ts, schemas.ts (zod), policies.ts, events.ts, __tests__/
  lib/
    rbac/permissions.ts # role→permission map + scope check  (written in Stage 1)
    i18n/config.ts      # languages, RTL, fallback chain       (written in Stage 1)
    security/           # argon2id, csrf, rate-limit, session, totp, crypto
    db.ts, audit.ts, storage.ts
prisma/schema.prisma, migrations/, seed.ts
content/seed/           # versioned seed content (courses, questions)
scripts/check-content.ts
docker-compose.yml, Dockerfile, .env.example
```

## 3. Access control (RBAC + scope)
* Roles: OWNER → COUNTRY_CEO → REGIONAL_DIRECTOR → RESTAURANT_DIRECTOR → SHIFT_MANAGER → STAFF, plus CONTENT_AUTHOR, CONTENT_REVIEWER, TRAINING_MANAGER, QUALITY_MANAGER, AUDITOR.
* A user holds N grants `(role, scopeType, scopeId)`; `RoleAssignment.scopeKey` is unique per user.
* Every server action calls `can(grants, permission, target)` — **default deny**. UI hiding is cosmetic only.
* **Data isolation:** all restaurant-scoped tables carry `countryId`; repositories always add `WHERE countryId IN (<user's countries>)`. Hardening option: PostgreSQL Row-Level Security with `SET LOCAL app.country_ids = ...` per request, so a coding mistake cannot leak another country's data.
* Authorisation tests (Stage 10) must include "CEO of country A requests country B → 403/404".

## 4. Security design (implemented in Stage 2)
* Passwords: Argon2id (`@node-rs/argon2`). Minimum 14 chars for Owner bootstrap. Lock-out after repeated failures + IP/email rate limiting (Redis).
* **Owner bootstrap:** only from environment variables, read once by `npm run db:seed`; `mustChangePassword = true`; 2FA enrolment forced on first login. No credentials in source code or frontend.
* Sessions: opaque random token in `HttpOnly; Secure; SameSite=Lax` cookie; only SHA-256 hash stored; revocable; idle + absolute expiry; re-auth for sensitive actions (freeze, role grant).
* 2FA: TOTP, secret encrypted with AES-256-GCM (key outside DB); hashed recovery codes.
* CSRF: double-submit/synchroniser token + Origin check on all mutations. XSS: React escaping, no `dangerouslySetInnerHTML` except sanitised lesson HTML (DOMPurify allow-list), strict CSP. SQLi: Prisma parameterisation, no raw string SQL.
* Uploads: type/size allow-list, SHA-256, private bucket, short-lived signed URLs.
* **AuditLog** is append-only (DB role without UPDATE/DELETE) with a hash chain (`prevHash`/`hash`) for tamper evidence.
* **Global Freeze / kill-switch:** `SystemControl` row checked in middleware; while frozen, all mutations return 503 except Owner.
* Backups: nightly `pg_dump` + WAL archiving to a separate bucket; monthly restore drill documented (Stage 10).

## 4a. Test integrity (anti-cheat requirements → how the schema supports them)
* Correct answers: `QuestionOption.isCorrect` is excluded from every client DTO; grading happens only in the `submitAttempt` service, inside one transaction.
* Per attempt: `QuizAttempt.shuffleSeed` + `AttemptQuestion.optionOrder` snapshot question order and option order, so each attempt differs and can be reviewed exactly.
* Timer: `deadlineAt` is enforced on the server (late submissions → `EXPIRED`).
* Pass mark default **80 %** (`Quiz.passScorePct`), `maxAttempts`, `retakeCooldownSec`; full history kept (no deletes); wrong-question analytics via index on `AttemptQuestion(questionId,isCorrect)`.
* Sequencing: `LessonPrerequisite` → lesson N+1 is unlocked only if all mandatory prerequisites are `COMPLETED`, checked server-side.

## 5. Multilingual design (uz, ru, ko, en, tr, kk, ar)
* UI strings: `UiTranslation(key, lang)` (+ file-based messages for build-time).
* Content strings: normalised `*Translation` tables per entity (Course, Module, LessonVersion, Question, Option, StandardVersion, ChecklistItem, PracticalCriterion) — separate from UI translations, as required.
* `TranslationStatus`: DRAFT → MACHINE → REVIEWED → APPROVED. Only REVIEWED/APPROVED are shown to learners in production; **safety-critical text (temperatures, allergens) must be human-reviewed per language before publishing.**
* Fallback chain: user language → country default → course fallback → `en` (`resolveLang`).
* Arabic: `dir="rtl"` on `<html>`, Tailwind logical utilities (`ms-*`, `ps-*`, `text-start`), mirrored icons.

## 6. Content model & how the Store Operation Manual maps in
Source: *Global Standardization Manual Vol.3 — Store Operation* (261 p.). Mapped to 10 courses (`content/seed/courses.skeleton.json`):

| Course | Area | Manual pages |
|---|---|---|
| brand-organization | GENERAL | 4–14 |
| store-operation-standards | GENERAL | 15–31 |
| quality | QUALITY | 32–57 |
| service | SERVICE | 58–85 |
| cleanliness | CLEANLINESS | 86–150 |
| profit / people / promotion | 3P | 151–195 |
| nso-training | GENERAL | 201–243 |
| ac-manual | GENERAL | 244–261 |

Pipeline (Stage 5): manual text → structured lesson blocks (EN source of truth) → translation to 6 languages (machine draft) → human review → publish. Existing Uzbek translation of the whole manual (done separately) seeds the `uz` column after review.
Pilot question bank: `content/seed/question-bank.pilot.json` — 10 questions × 7 languages; `npm run content:check` fails the build if any language/option is missing or a question lacks exactly one correct answer.

## 7. Database schema summary (`prisma/schema.prisma`)
~55 models. Highlights: scope-based `RoleAssignment`; `Employment` history; versioned `LessonVersion`; `QuizAttempt`/`AttemptQuestion` snapshots; separate `PracticalAssessment` (theory and practical stored apart); `Standard`/`StandardVersion`/`StandardApproval`; `Inspection` → `InspectionItemResult` → `CorrectiveAction` (1-to-1, created in the same transaction when an item FAILS); append-only `AuditLog`; `SystemControl` + `FreezeEvent`. Learning/audit history is archived, never deleted (`archivedAt`, no cascade deletes on history tables).

## 8. Stage plan (from the master prompt)
1 Architecture + schema ← **this document** · 2 Auth + Owner panel · 3 Country/Region/Restaurant · 4 Employees & roles · 5 Academy + content · 6 Testing + certification · 7 QSC + Standards Hub · 8 Audit/Inspection · 9 Analytics · 10 Security hardening, tests, deployment.

## 9. Verification status (honest report)
| Item | Status |
|---|---|
| Architecture, RBAC matrix, i18n design | Done (design) |
| `schema.prisma` | Written; **not validated** — the build sandbox had no network, so `prisma validate` / `migrate` was never run. First command to run: `npm run db:validate` |
| `seed.ts`, `check-content.ts` | Written; **not executed** |
| Seed content (10 courses × 7 languages, 10 questions × 7 languages) | Generated; structure validated by script (every language present, exactly 1 correct answer). Non-EN/UZ texts are **machine drafts** — need native review |
| Next.js app, UI, tests, migrations | **Not started** (Stages 2–10) |
| Decision needed before Stage 2 | Confirm: Argon2id vs bcrypt; own sessions vs Auth.js; RLS yes/no; where object storage runs |
