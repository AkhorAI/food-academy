// Integration test for Stage 6 — needs PostgreSQL (DIRECT_URL = owner role, DATABASE_URL = academy_app) after migrate + db:harden.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

const run = !!process.env.DIRECT_URL && !!process.env.DATABASE_URL;
const opts = { skip: run ? false : "DB env not set" };

test("Quiz: no answer leak, server grading, limits, certificate, isolation", opts, async () => {
  const Q = await import("../modules/quiz/quiz-service.ts");
  const { scopeFromGrants } = await import("../lib/rbac/scope.ts");
  const owner = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
  const tag = Date.now().toString(36).toUpperCase().slice(-4);
  const cc = `Q${String.fromCharCode(65 + (parseInt(tag, 36) % 26))}`;
  const cc2 = `${cc[0]}${String.fromCharCode(65 + ((cc.charCodeAt(1) - 64) % 26))}`;
  const meta = { ip: "127.0.0.1", userAgent: "test" };
  const rej = (p: Promise<unknown>, code: string) => assert.rejects(p, (e: any) => e?.code === code, `expected ${code}`);
  const mk = async (name: string, role: any, scopeType: any, ids: Record<string, string | null>) => {
    const u = await owner.user.create({ data: { email: `${name}-${tag}@test.local`.toLowerCase(), fullName: name, passwordHash: "x", preferredLang: "en" } });
    await owner.roleAssignment.create({ data: { userId: u.id, role, scopeType, countryId: ids.countryId, regionId: ids.regionId, restaurantId: ids.restaurantId, scopeKey: `${role}|${scopeType}|${ids.restaurantId ?? ids.countryId ?? "g"}` } });
    const grant = { role, scopeType, ...ids };
    return { u, ctx: { user: { id: u.id, preferredLang: "en" }, session: {}, grants: [grant], scope: scopeFromGrants([grant] as any), gate: "ok", csrf: "" } as any };
  };
  try {
    const A = await owner.country.create({ data: { code: cc, name: `QA${tag}`, enabledLangs: ["en"] } });
    const B = await owner.country.create({ data: { code: cc2, name: `QB${tag}`, enabledLangs: ["en"] } });
    const r = await owner.region.create({ data: { countryId: A.id, name: `r-${tag}` } });
    const x = await owner.restaurant.create({ data: { countryId: A.id, regionId: r.id, code: `${cc}-Q${tag}`, name: "X" } });
    const pos = await owner.position.upsert({ where: { code: "CASHIER" }, update: {}, create: { code: "CASHIER", nameEn: "Cashier" } });
    const author = await mk("qauthor", "CONTENT_AUTHOR", "COUNTRY", { countryId: A.id, regionId: null, restaurantId: null });
    const reviewer = await mk("qreviewer", "CONTENT_REVIEWER", "COUNTRY", { countryId: A.id, regionId: null, restaurantId: null });
    const foreign = await mk("qforeign", "CONTENT_AUTHOR", "COUNTRY", { countryId: B.id, regionId: null, restaurantId: null });
    const learner = await mk("qlearner", "STAFF", "RESTAURANT", { countryId: A.id, regionId: r.id, restaurantId: x.id });
    await owner.employment.create({ data: { userId: learner.u.id, restaurantId: x.id, countryId: A.id, positionId: pos.id, hiredAt: new Date() } });

    // course with one published lesson, assigned to the learner
    const course = await owner.course.create({ data: { slug: `qc-${tag.toLowerCase()}`, countryId: A.id, status: "PUBLISHED" } });
    const mod = await owner.module.create({ data: { courseId: course.id, slug: "m" } });
    const les = await owner.lesson.create({ data: { moduleId: mod.id, slug: "l" } });
    const ver = await owner.lessonVersion.create({ data: { lessonId: les.id, versionNo: 1, status: "PUBLISHED" } });
    await owner.lesson.update({ where: { id: les.id }, data: { currentVersionId: ver.id } });
    await owner.assignment.create({ data: { userId: learner.u.id, courseId: course.id, source: "MANUAL" } });

    // questions: create → four-eyes → publish
    const mkQ = async (n: number) => {
      const q = await Q.createQuestion(author.ctx, { area: "CLEANLINESS", countryId: A.id, options: [{ key: "A", isCorrect: true }, { key: "B", isCorrect: false }, { key: "C", isCorrect: false }],
        translations: { en: { text: `Question number ${n}?`, explanation: "Because.", options: { A: "right", B: "wrong 1", C: "wrong 2" } } } }, meta);
      await Q.transitionQuestion(author.ctx, q.id, "submit", meta);
      await rej(Q.transitionQuestion(author.ctx, q.id, "approve", meta), "forbidden");
      await Q.transitionQuestion(reviewer.ctx, q.id, "approve", meta);
      await rej(Q.transitionQuestion(reviewer.ctx, q.id, "publish", meta), "fallback_unreviewed");
      await Q.setQuestionTranslationStatus(reviewer.ctx, q.id, "en", "REVIEWED", meta);
      await Q.transitionQuestion(reviewer.ctx, q.id, "publish", meta);
      return q.id;
    };
    const ids = [await mkQ(1), await mkQ(2), await mkQ(3), await mkQ(4)];
    await rej(Q.createQuestion(author.ctx, { area: "QUALITY", countryId: A.id, options: [{ key: "A", isCorrect: true }, { key: "B", isCorrect: true }],
      translations: { en: { text: "Two right answers?", options: { A: "x", B: "y" } } } }, meta), "invalid_question");
    await rej(Q.getQuestionEditor(foreign.ctx, ids[0]), "not_found");

    const quiz = await Q.createQuiz(author.ctx, { code: `QZ-${tag}`, courseId: course.id, passScorePct: 75, maxAttempts: 2, timeLimitSec: 600, retakeCooldownSec: 0, certValidityMonths: 6 }, meta);
    await Q.setQuizQuestions(author.ctx, quiz.id, { questionIds: ids }, meta);
    await rej(Q.publishQuiz(author.ctx, quiz.id, meta), "forbidden");
    await Q.publishQuiz(reviewer.ctx, quiz.id, meta);

    const rd = await mk("qrdir", "RESTAURANT_DIRECTOR", "RESTAURANT", { countryId: A.id, regionId: r.id, restaurantId: x.id });
    await rej(Q.startAttempt(rd.ctx, quiz.id, meta), "not_found"); // a director who is not assigned the course cannot sit its test
    await owner.lessonProgress.create({ data: { userId: learner.u.id, lessonId: les.id, lessonVersionId: ver.id, status: "IN_PROGRESS" } });
    await rej(Q.startAttempt(learner.ctx, quiz.id, meta), "course_incomplete"); // lessons first
    await owner.lessonProgress.updateMany({ where: { userId: learner.u.id }, data: { status: "COMPLETED" } });

    const { attemptId } = await Q.startAttempt(learner.ctx, quiz.id, meta);
    assert.equal((await Q.startAttempt(learner.ctx, quiz.id, meta)).attemptId, attemptId); // resumes the open attempt

    const open = await Q.getAttempt(learner.ctx, attemptId, meta);
    assert.equal(open.questions.length, 4);
    assert.ok(open.secondsLeft! > 0 && open.secondsLeft! <= 600);
    assert.ok(!JSON.stringify(open).includes("isCorrect") && !JSON.stringify(open).includes("Because.")); // no answer leak before submit
    await rej(Q.getAttempt(foreign.ctx, attemptId, meta), "not_found");

    // answer 3 of 4 correctly (find the "right" option by text — client-visible text only)
    for (const [i, q] of open.questions.entries()) {
      const right = q.options.find((o: any) => o.text === "right")!; const wrong = q.options.find((o: any) => o.text !== "right")!;
      await Q.saveAnswer(learner.ctx, attemptId, { attemptQuestionId: q.id, optionIds: [i < 3 ? right.id : wrong.id] }, meta);
    }
    await rej(Q.saveAnswer(learner.ctx, attemptId, { attemptQuestionId: open.questions[0].id, optionIds: open.questions[0].options.map((o: any) => o.id) }, meta), "invalid_answer"); // single choice, 3 picks
    await Q.submitAttempt(learner.ctx, attemptId, meta);
    await rej(Q.saveAnswer(learner.ctx, attemptId, { attemptQuestionId: open.questions[0].id, optionIds: [] }, meta), "attempt_closed");

    const done = await Q.getAttempt(learner.ctx, attemptId, meta);
    assert.equal(done.result?.scorePct, 75); assert.equal(done.result?.passed, true); // 3/4 = 75 ≥ 75
    assert.ok(done.questions.every((q: any) => q.explanation === "Because.")); // explanations only after submit
    const certs = await Q.myCertificates(learner.ctx);
    assert.equal(certs.length, 1); assert.match(certs[0].number, new RegExp(`^MT-${cc}-\\d{4}-\\d{6}$`)); assert.equal(certs[0].state, "VALID");
    const mistakes = await Q.myMistakes(learner.ctx); assert.equal(mistakes.length, 1);

    // retake limits: 2 attempts max → second is allowed, third is not
    const a2 = await Q.startAttempt(learner.ctx, quiz.id, meta); await Q.submitAttempt(learner.ctx, a2.attemptId, meta);
    await rej(Q.startAttempt(learner.ctx, quiz.id, meta), "no_attempts_left");

    // revoke needs a manager inside the country; the foreign author cannot even see it
    await rej(Q.revokeCertificate(foreign.ctx, certs[0].id, { reason: "not allowed here at all" }, meta), "not_found");
  } finally { await owner.$disconnect(); }
});
