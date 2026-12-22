# Stage 5 — Academy & Content Management

## Architecture
- **Content model.** Course → Module → Lesson → immutable `LessonVersion` → per-language `LessonVersionTranslation`. A lesson body is a list of typed blocks (`heading, text, list, callout, image, video, audio, pdf, checklist, reveal`). Text is plain text, rendered as React text nodes — there is no HTML path, so stored XSS through content is not possible. `validateBlocks` whitelists fields and drops unknown ones.
- **Workflow.** DRAFT → IN_REVIEW → APPROVED → PUBLISHED → ARCHIVED. Only DRAFT is editable. Four-eyes: the author cannot approve (also cannot mark own translation reviewed). Rejecting needs a note. Publishing needs the course fallback language REVIEWED/APPROVED. Publishing a new version archives the previous one; learners keep seeing the published version while a new draft is edited.
- **Languages.** Learners see only REVIEWED/APPROVED translations (MACHINE only if `ALLOW_MACHINE_TRANSLATIONS=true`). Chain: user language → country default → course fallback → en. Editing a translation resets it to DRAFT.
- **Sequential unlocking.** `LessonPrerequisite`; cycle detection on write; `getLesson`/`completeLesson` refuse locked lessons with `lesson_locked` (server-side). Studio has a per-lesson "opens after previous lesson" toggle.
- **Anti-skip.** Heartbeats credit at most the real elapsed server time (+2 s, max 30 s per beat); completion requires a minimum time derived from word count (10–120 s).
- **Media.** Two steps: presigned PUT (SigV4 on node:crypto, verified against AWS's official vector) → `confirm` re-reads the object, checks size, magic bytes and SHA-256, then creates `MediaAsset`. Allow-list: png/jpeg/webp/mp4/webm/mp3/m4a/pdf; no SVG/HTML/JS. Downloads use 5-minute signed URLs; country-owned assets are visible only inside that country.
- **Assignment.** Position → course templates (`ProgramTemplate`, Owner / global Training Manager) are applied automatically on hire/transfer (Stage 4 `autoAssignPrograms`). Directors can assign/cancel inside their scope (`course:assign`); history is never deleted.

## Files
`src/lib/content/{blocks,workflow}.ts`, `src/lib/learning/progress.ts`, `src/lib/storage/s3-presign.ts`, `src/lib/security/signed-token.ts` (pure, unit-tested) · `src/modules/{content,learning,media}/*-service.ts` · `src/app/api/{studio,learn,media,assign,programs}/**` · `src/app/{learn,studio}/**` · `src/components/{AppFrame,block-view,lesson-player,studio-client}.tsx` · `scripts/{build_manual_pack.py,check-pack.ts,import-manual.ts}` · `content/manual/pack.json`.

Schema delta (new migration needed): `LessonProgress.lastBeatAt`, `LessonVersion.reviewNote/submittedAt/reviewedAt`. Env: `S3_REGION`, `S3_PUBLIC_ENDPOINT`, `ALLOW_MACHINE_TRANSLATIONS`.

## Commands
```
npm install && npx prisma migrate dev --name stage5 && npm run db:harden
npm run typecheck && npm test && npm run test:db
npm run content:check-pack          # validates the manual pack, no DB
npm run content:import              # DIRECT_URL = owner role; lessons land IN_REVIEW
```

## Manual import
`pack.json`: 11 courses, 183 lessons (one per manual page that has text), ~45k English words. EN = source, UZ = machine translation taken from the translated PDF. Imported lessons are **not visible to learners**: EN is DRAFT until a reviewer marks it reviewed, UZ is MACHINE. Pages are split into plain-text paragraphs and lists; tables become running text and **images/diagrams from the PDF are not imported** (media must be uploaded in the Studio). Lessons are chained sequentially by default.

## Status
Done and unit-tested (39 tests): block validation, workflow/four-eyes, language fallback, unlocking, cycles, time credit, SigV4, upload policy, signed tokens, pack validation.
Written but **never run** (no Prisma engine / PostgreSQL / browser here): services, API routes, pages, client components, `db-academy.test.ts`. `tsc` was run: no errors outside the ones caused by the missing generated Prisma client.
Not done: other 5 languages for lesson text; bulk review/publish for the 183 imported lessons (each is reviewed one by one in the Studio); media library browser; prerequisite editor beyond "after previous lesson"; lesson-level search; course/module reordering UI (`sortOrder` set on create only); questions/tests (Stage 6).
Needs native review: kk/ko/tr/ar UI texts (machine drafts).
