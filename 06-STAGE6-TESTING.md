# Stage 6 — Testing & Certification

## Architecture
- **Pure engine** `src/lib/quiz/engine.ts` (unit-tested): seeded shuffle, attempt plan, exact-match grading, scoring, selection validation, deadline/grace, attempt limits + cooldown, question-shape rules, mistake analysis, certificate numbers/states.
- **Service** `src/modules/quiz/quiz-service.ts`: question bank authoring + workflow, quizzes, learner attempts, history, mistakes, certificates.
- **No answer leak.** While an attempt is `IN_PROGRESS`, `getAttempt` selects only option id + text. `isCorrect`, `isCorrect` per question and explanations are added only after submit. `saveAnswer` accepts only option ids that belong to that attempt's question (`optionOrder`) and the right count for its type.
- **Shuffling.** Each attempt gets a random `shuffleSeed`; the question subset, question order and option order are derived from it and stored in `AttemptQuestion` (a snapshot — the same attempt always renders the same way; every new attempt differs). True/False keeps its natural order.
- **Grading** is on the server from stored selections: exact match, no partial credit for multi-choice. Pass mark per quiz, default 80%. Weighted by `QuizQuestion.weight`.
- **Time.** `deadlineAt` is set on the server; 5 s grace. If the deadline passes, the next call (state, save, start) auto-finalises the attempt as `EXPIRED` and grades whatever was saved.
- **Limits.** `maxAttempts`, `retakeCooldownSec`; a double click cannot create two attempts (unique `quizId,userId,attemptNo`); an open attempt is resumed, not duplicated.
- **Gate.** To start a test the learner must be assigned the course and have completed every mandatory lesson (`course_incomplete`).
- **Languages.** A question is eligible only if a human-reviewed (REVIEWED/APPROVED) translation exists in the user→country→English chain. Option texts follow the question's chosen language.
- **Question workflow.** DRAFT → IN_REVIEW → APPROVED → PUBLISHED → ARCHIVED, four-eyes (author cannot approve or mark own translation reviewed), publishing needs the English text reviewed. Only DRAFT is editable; to change a published question, archive it and create a new one (attempts reference options, so history stays exact).
- **Certificates.** Issued automatically when a final-exam attempt is passed: `MT-<country>-<year>-<seq>`, optional expiry (`certValidityMonths`, default 12), states VALID/EXPIRING (≤30 days)/EXPIRED/REVOKED. Revocation needs a reason ≥10 chars, a manager in the employee's country, and is audited.
- **Database guards** (`prisma/sql/04_invariants.sql`): once an attempt is not `IN_PROGRESS`, its score, per-question correctness and answers cannot be changed — even by the application role. Attempt history, answers and certificates cannot be deleted (`01_grants.sql`).
- **Data isolation.** Questions/quizzes with `countryId = NULL` are global. Because the RLS policy hides NULL-country rows from non-global users, these tables are guarded in the service layer (`visibleCountry`) rather than by RLS. Attempts, answers and certificates belong to the learner and are read through `withScope`.

## Screens
Learner: course page → quiz card → `/learn/attempts/:id` (timer, autosave, submit) → result with review → `/learn/results` (certificates, history, most-missed questions).
Studio: `/studio/questions` (list, filter, editor with 7 language tabs, workflow buttons, mark translation reviewed) and `/studio/quizzes` (create, choose published questions, publish).

## Question bank
`content/seed/question-bank.manual.json` — 22 questions (EN + UZ) written from statements in the manual, each with a page reference (food safety, hand hygiene, thawing, storage, cross-contamination), plus the 10 pilot questions (7 languages). `npm run questions:check` validates all banks without a database; `npm run questions:import` loads them as DRAFT. Nothing is learner-visible until a different person reviews and publishes it.

## Commands
```
npx prisma migrate dev --name stage6 && npm run db:harden
npm run typecheck && npm test && npm run test:db
npm run questions:check && npm run questions:import   # DIRECT_URL = owner role
```
Schema delta: `Question.countryId/createdById/reviewedById`, `Quiz.certValidityMonths/countryId`.

## Status
Done and unit-tested (49 tests total, 10 new for the engine). Written but **never run** (no PostgreSQL / Prisma engine / browser here): the service, API routes, pages, `db-quiz.test.ts`, the new triggers. `tsc` shows no errors except those caused by the missing generated Prisma client.
Not done: only 32 questions (the manual supports hundreds; recipes, service, QSC, finance chapters have none) and only EN+UZ for the 22 new ones; no question import via the UI/CSV; no manager view of other people's attempts (Stage 9 analytics); no printable/PDF certificate and no public verification page; no notifications for expiring certificates (Stage 8/9); no "retake required N days before expiry" automation; practical assessment is Stage 7.
Needs review: all UI strings in kk/ko/tr/ar; every imported question (DRAFT).
