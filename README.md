# Mom's Touch Academy & Standards Hub

Stage 1 — architecture & schema: `docs/01-ARCHITECTURE.md`
Stage 2 — authentication & Owner panel: `docs/02-STAGE2-AUTH-OWNER.md` (run instructions inside)
Stage 3 — country / region / restaurant management: `docs/03-STAGE3-ORG-MANAGEMENT.md`
Stage 4 — employees & roles: `docs/04-STAGE4-PEOPLE-ROLES.md`

```bash
cp .env.example .env && docker compose up -d db redis minio && npm install
npx prisma migrate dev --name init && npm run db:harden && npm run db:seed
npm test && npm run test:db && npm run dev
```

## Stage 5 — Academy & Content Management
See `docs/05-STAGE5-ACADEMY.md`. Learner area `/learn`, authoring `/studio`. Import the Store Operation Manual with `npm run content:import`.

## Stage 6 — Testing & Certification
See `docs/06-STAGE6-TESTING.md`. Tests at `/learn/attempts/:id`, authoring at `/studio/questions` and `/studio/quizzes`. Load the question bank with `npm run questions:import`.

## Stage 7 — QSC, practical training, Standards Hub
See `docs/07-STAGE7-QSC-STANDARDS.md`. Pages: `/learn/standards`, `/learn/practical`, `/learn/qsc`, `/learn/notifications`, `/studio/standards`, `/studio/practical`.

## Stage 8 — Audit, inspections, Corrective Actions
See `docs/08-STAGE8-AUDIT-INSPECTION.md`. Pages: `/learn/inspections`, `/learn/corrective`, `/studio/checklists`.

## Stage 9 — Analytics and reminders
See `docs/09-STAGE9-ANALYTICS.md`. Page: `/learn/analytics`. Daily job: `npm run reminders`.

## Running & verification
See `docs/10-RUNNING-AND-VERIFICATION.md`.
