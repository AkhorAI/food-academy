import { z } from "zod";
import { prisma, withScope, type Tx } from "../../lib/db.ts";
import { audit } from "../../lib/audit.ts";
import { AppError, forbidden } from "../../lib/errors.ts";
import { can, type Permission } from "../../lib/rbac/permissions.ts";
import { getEnv } from "../../lib/env.ts";
import { newToken } from "../../lib/security/tokens.ts";
import type { AuthContext, ClientMeta } from "../../lib/security/session.ts";
import { assertNotFrozen } from "../platform/freeze.ts";
import { LANGS } from "../../lib/i18n/config.ts";
import { checkTransition, resolveContentLang, type ContentStatus, type Lang, type TStatus } from "../../lib/content/workflow.ts";
import { addMonths, buildAttemptPlan, canStartAttempt, certificateNumber, checkQuestionShape, deadlineFor, certState, gradeQuestion, isExpired, isPassed, missedQuestions, scoreAttempt, secondsLeft, validateSelection, type QType } from "../../lib/quiz/engine.ts";

const id = z.string().min(8).max(64);
const lang = z.enum(LANGS);
const gate = (ctx: AuthContext) => { if (ctx.gate !== "ok") throw new AppError("session_incomplete", 403); };
const nf = () => new AppError("not_found", 404);
const allowMachine = () => getEnv().ALLOW_MACHINE_TRANSLATIONS === "true";
const need = (ctx: AuthContext, p: Permission, countryId: string | null) => { if (!can(ctx.grants, p, { countryId })) throw forbidden(); };
const visibleCountry = (ctx: AuthContext, c: string | null) => c === null || ctx.scope.isGlobal || ctx.scope.countryIds.includes(c);
const AREAS = ["GENERAL", "QUALITY", "SERVICE", "CLEANLINESS", "PROFIT", "PEOPLE", "PROMOTION"] as const;
const TYPES = ["SINGLE_CHOICE", "MULTI_CHOICE", "TRUE_FALSE"] as const;

// ═════════════════ QUESTION BANK (authoring) ═════════════════
const questionSchema = z.object({
  code: z.string().regex(/^[A-Z0-9-]{3,30}$/).optional(),
  area: z.enum(AREAS), type: z.enum(TYPES).default("SINGLE_CHOICE"), difficulty: z.number().int().min(1).max(3).default(1),
  tags: z.array(z.string().max(40)).max(10).default([]), sourceRef: z.string().max(200).optional(), countryId: id.nullable().default(null),
  options: z.array(z.object({ key: z.string().regex(/^[A-H]$/), isCorrect: z.boolean() })).min(2).max(8),
  translations: z.record(lang, z.object({ text: z.string().trim().min(3).max(1000), explanation: z.string().trim().max(2000).optional(), options: z.record(z.string(), z.string().trim().min(1).max(400)) })),
}).superRefine((q, c) => {
  const keys = new Set(q.options.map((o) => o.key));
  if (keys.size !== q.options.length) c.addIssue({ code: "custom", message: "dup_keys" });
  if (!q.translations.en) c.addIssue({ code: "custom", message: "en_required" }); // English is the fallback for every question
  for (const [l, t] of Object.entries(q.translations)) for (const k of keys) if (!t?.options[k]) c.addIssue({ code: "custom", message: `missing_option_${l}_${k}` });
});

function randomCode(area: string) { return `Q-${area.slice(0, 2)}-${newToken().slice(0, 6).toUpperCase().replace(/[^A-Z0-9]/g, "X")}`; }

async function writeQuestion(tx: Tx, qid: string, i: z.infer<typeof questionSchema>) {
  await tx.questionTranslation.deleteMany({ where: { questionId: qid } });
  await tx.questionOption.deleteMany({ where: { questionId: qid } }); // only ever called for DRAFT questions that no attempt has seen
  for (const [n, o] of i.options.entries()) {
    const opt = await tx.questionOption.create({ data: { questionId: qid, key: o.key, isCorrect: o.isCorrect, sortOrder: n } });
    for (const [l, t] of Object.entries(i.translations)) await tx.optionTranslation.create({ data: { optionId: opt.id, lang: l as Lang, text: t!.options[o.key] } });
  }
  for (const [l, t] of Object.entries(i.translations)) await tx.questionTranslation.create({ data: { questionId: qid, lang: l as Lang, text: t!.text, explanation: t!.explanation ?? null, status: "DRAFT" } });
}

export async function createQuestion(ctx: AuthContext, raw: unknown, meta: ClientMeta) {
  gate(ctx); const i = questionSchema.parse(raw);
  need(ctx, "quiz:manage", i.countryId); await assertNotFrozen(ctx, i.countryId);
  checkQuestionShape(i.type as QType, i.options.map((o) => o.isCorrect));
  return prisma.$transaction(async (tx) => {
    const q = await tx.question.create({ data: { code: i.code ?? randomCode(i.area), area: i.area, type: i.type, difficulty: i.difficulty, tags: i.tags, sourceRef: i.sourceRef, countryId: i.countryId, createdById: ctx.user.id } })
      .catch((e: { code?: string }) => { if (e?.code === "P2002") throw new AppError("slug_exists", 409); throw e; });
    await writeQuestion(tx, q.id, i);
    await audit(tx, { actorId: ctx.user.id, action: "question.create", entityType: "Question", entityId: q.id, countryId: i.countryId, ip: meta.ip, userAgent: meta.userAgent });
    return { id: q.id, code: q.code };
  });
}

async function questionFor(tx: Tx, ctx: AuthContext, qid: string) {
  const q = await tx.question.findUnique({ where: { id: qid }, include: { translations: true, options: { orderBy: { sortOrder: "asc" }, include: { translations: true } } } });
  if (!q || !visibleCountry(ctx, q.countryId)) throw nf();
  return q;
}

export async function updateQuestion(ctx: AuthContext, qid: string, raw: unknown, meta: ClientMeta) {
  gate(ctx); const i = questionSchema.parse(raw);
  checkQuestionShape(i.type as QType, i.options.map((o) => o.isCorrect));
  return prisma.$transaction(async (tx) => {
    const q = await questionFor(tx, ctx, qid);
    need(ctx, "quiz:manage", q.countryId); await assertNotFrozen(ctx, q.countryId);
    if (q.status !== "DRAFT") throw new AppError("not_editable", 409);
    if (i.countryId !== q.countryId) throw new AppError("validation_error", 400);
    await tx.question.update({ where: { id: qid }, data: { area: i.area, type: i.type, difficulty: i.difficulty, tags: i.tags, sourceRef: i.sourceRef } });
    await writeQuestion(tx, qid, i);
    await audit(tx, { actorId: ctx.user.id, action: "question.update", entityType: "Question", entityId: qid, countryId: q.countryId, ip: meta.ip, userAgent: meta.userAgent });
    return { ok: true };
  });
}

const QSTEP: Record<string, { to: ContentStatus; perm: Permission }> = {
  submit: { to: "IN_REVIEW", perm: "quiz:manage" }, approve: { to: "APPROVED", perm: "content:review" }, reject: { to: "DRAFT", perm: "content:review" },
  publish: { to: "PUBLISHED", perm: "content:publish" }, archive: { to: "ARCHIVED", perm: "content:publish" },
};
/** Same four-eyes workflow as lessons. Publishing needs the English text reviewed. */
export async function transitionQuestion(ctx: AuthContext, qid: string, step: string, meta: ClientMeta) {
  gate(ctx); const s = QSTEP[step]; if (!s) throw new AppError("validation_error", 400);
  return prisma.$transaction(async (tx) => {
    const q = await questionFor(tx, ctx, qid);
    need(ctx, s.perm, q.countryId); await assertNotFrozen(ctx, q.countryId);
    checkTransition({ from: q.status as ContentStatus, to: s.to, actorId: ctx.user.id, authorId: q.createdById });
    if (step === "publish") { const en = q.translations.find((t) => t.lang === "en"); if (!en || (en.status !== "REVIEWED" && en.status !== "APPROVED")) throw new AppError("fallback_unreviewed", 409); }
    await tx.question.update({ where: { id: qid }, data: { status: s.to, reviewedById: step === "approve" || step === "reject" ? ctx.user.id : q.reviewedById, archivedAt: step === "archive" ? new Date() : null } });
    await audit(tx, { actorId: ctx.user.id, action: `question.${step}`, entityType: "Question", entityId: qid, countryId: q.countryId, ip: meta.ip, userAgent: meta.userAgent, before: { status: q.status }, after: { status: s.to } });
    return { status: s.to };
  });
}

export async function setQuestionTranslationStatus(ctx: AuthContext, qid: string, l: string, status: string, meta: ClientMeta) {
  gate(ctx); const lg = lang.parse(l); const st = z.enum(["DRAFT", "REVIEWED", "APPROVED"]).parse(status);
  return prisma.$transaction(async (tx) => {
    const q = await questionFor(tx, ctx, qid);
    need(ctx, "content:review", q.countryId); await assertNotFrozen(ctx, q.countryId);
    if (q.createdById === ctx.user.id && st !== "DRAFT") throw new AppError("four_eyes", 403);
    if (!q.translations.some((t) => t.lang === lg)) throw nf();
    await tx.questionTranslation.update({ where: { questionId_lang: { questionId: qid, lang: lg } }, data: { status: st } });
    await audit(tx, { actorId: ctx.user.id, action: "question.translation.status", entityType: "Question", entityId: qid, countryId: q.countryId, ip: meta.ip, userAgent: meta.userAgent, after: { lang: lg, status: st } });
    return { ok: true };
  });
}

const listSchema = z.object({ area: z.enum(AREAS).optional(), status: z.enum(["DRAFT", "IN_REVIEW", "APPROVED", "PUBLISHED", "ARCHIVED"]).optional(), q: z.string().max(80).optional(), page: z.coerce.number().int().min(1).max(1000).default(1) });
export async function listQuestions(ctx: AuthContext, raw: unknown) {
  gate(ctx); if (!ctx.grants.some((g) => ["OWNER", "COUNTRY_CEO", "CONTENT_AUTHOR", "CONTENT_REVIEWER", "TRAINING_MANAGER", "QUALITY_MANAGER"].includes(g.role))) throw forbidden();
  const f = listSchema.parse(raw);
  const where = { ...(ctx.scope.isGlobal ? {} : { OR: [{ countryId: null }, { countryId: { in: ctx.scope.countryIds } }] }), ...(f.area ? { area: f.area } : {}), ...(f.status ? { status: f.status } : {}),
    ...(f.q ? { OR: [{ code: { contains: f.q, mode: "insensitive" as const } }, { translations: { some: { text: { contains: f.q, mode: "insensitive" as const } } } }] } : {}) };
  const [total, items] = await Promise.all([prisma.question.count({ where }), prisma.question.findMany({ where, orderBy: { code: "asc" }, skip: (f.page - 1) * 25, take: 25, include: { translations: { select: { lang: true, text: true, status: true } } } })]);
  return { total, page: f.page, items };
}
/** Authoring view: includes isCorrect — only for people who may manage questions in that scope. */
export async function getQuestionEditor(ctx: AuthContext, qid: string) {
  gate(ctx);
  return prisma.$transaction(async (tx) => { const q = await questionFor(tx, ctx, qid); need(ctx, "quiz:manage", q.countryId); return q; });
}

// ═════════════════ QUIZZES ═════════════════
const quizSchema = z.object({
  code: z.string().regex(/^[A-Z0-9-]{3,30}$/), courseId: id, passScorePct: z.number().int().min(1).max(100).default(80), timeLimitSec: z.number().int().min(60).max(14400).nullable().default(null),
  maxAttempts: z.number().int().min(1).max(20).nullable().default(null), questionCount: z.number().int().min(1).max(200).nullable().default(null),
  shuffleQuestions: z.boolean().default(true), shuffleOptions: z.boolean().default(true), retakeCooldownSec: z.number().int().min(0).max(30 * 86400).default(0),
  isFinalExam: z.boolean().default(true), certValidityMonths: z.number().int().min(1).max(60).nullable().default(12),
});
export async function createQuiz(ctx: AuthContext, raw: unknown, meta: ClientMeta) {
  gate(ctx); const i = quizSchema.parse(raw);
  return prisma.$transaction(async (tx) => {
    const c = await tx.course.findUnique({ where: { id: i.courseId } });
    if (!c || !visibleCountry(ctx, c.countryId)) throw nf();
    need(ctx, "quiz:manage", c.countryId); await assertNotFrozen(ctx, c.countryId);
    const z = await tx.quiz.create({ data: { ...i, countryId: c.countryId } }).catch((e: { code?: string }) => { if (e?.code === "P2002") throw new AppError("slug_exists", 409); throw e; });
    await audit(tx, { actorId: ctx.user.id, action: "quiz.create", entityType: "Quiz", entityId: z.id, countryId: c.countryId, ip: meta.ip, userAgent: meta.userAgent });
    return { id: z.id };
  });
}
export async function setQuizQuestions(ctx: AuthContext, quizId: string, raw: unknown, meta: ClientMeta) {
  gate(ctx); const ids = z.array(id).max(500).parse((raw as { questionIds?: unknown })?.questionIds);
  return prisma.$transaction(async (tx) => {
    const quiz = await tx.quiz.findUnique({ where: { id: quizId } });
    if (!quiz || !visibleCountry(ctx, quiz.countryId)) throw nf();
    need(ctx, "quiz:manage", quiz.countryId); await assertNotFrozen(ctx, quiz.countryId);
    if (quiz.status === "PUBLISHED") throw new AppError("not_editable", 409);
    const qs = await tx.question.findMany({ where: { id: { in: ids } } });
    if (qs.length !== new Set(ids).size || qs.some((q) => !visibleCountry(ctx, q.countryId) || (q.countryId !== null && q.countryId !== quiz.countryId))) throw nf();
    await tx.quizQuestion.deleteMany({ where: { quizId } });
    await tx.quizQuestion.createMany({ data: [...new Set(ids)].map((questionId, n) => ({ quizId, questionId, sortOrder: n })) });
    await audit(tx, { actorId: ctx.user.id, action: "quiz.questions.set", entityType: "Quiz", entityId: quizId, countryId: quiz.countryId, ip: meta.ip, userAgent: meta.userAgent, after: { count: ids.length } });
    return { ok: true };
  });
}
export async function publishQuiz(ctx: AuthContext, quizId: string, meta: ClientMeta) {
  gate(ctx);
  return prisma.$transaction(async (tx) => {
    const quiz = await tx.quiz.findUnique({ where: { id: quizId }, include: { questions: { include: { question: { select: { status: true } } } } } });
    if (!quiz || !visibleCountry(ctx, quiz.countryId)) throw nf();
    need(ctx, "content:publish", quiz.countryId); await assertNotFrozen(ctx, quiz.countryId);
    const ready = quiz.questions.filter((x) => x.question.status === "PUBLISHED").length;
    if (ready === 0 || (quiz.questionCount && ready < quiz.questionCount)) throw new AppError("quiz_empty", 409);
    await tx.quiz.update({ where: { id: quizId }, data: { status: "PUBLISHED" } });
    await audit(tx, { actorId: ctx.user.id, action: "quiz.publish", entityType: "Quiz", entityId: quizId, countryId: quiz.countryId, ip: meta.ip, userAgent: meta.userAgent, after: { ready } });
    return { ok: true };
  });
}
export async function listQuizzes(ctx: AuthContext) {
  gate(ctx);
  return prisma.quiz.findMany({ where: ctx.scope.isGlobal ? {} : { OR: [{ countryId: null }, { countryId: { in: ctx.scope.countryIds } }] }, orderBy: { code: "asc" }, include: { _count: { select: { questions: true } }, course: { select: { slug: true } } } });
}

// ═════════════════ LEARNER: attempts ═════════════════
async function userCountryCode(tx: Tx, userId: string) {
  const e = await tx.employment.findFirst({ where: { userId, endedAt: null }, include: { country: { select: { code: true } } } });
  return e?.country.code ?? "GL";
}
async function countryLang(tx: Tx, userId: string): Promise<Lang | null> {
  const e = await tx.employment.findFirst({ where: { userId, endedAt: null }, include: { country: { select: { defaultLang: true } } } });
  return (e?.country.defaultLang as Lang) ?? null;
}

/** Learner-facing card for the course page. */
export async function quizzesForCourse(ctx: AuthContext, courseId: string) {
  gate(ctx); id.parse(courseId);
  return withScope(ctx.scope, async (tx) => {
    const a = await tx.assignment.findUnique({ where: { userId_courseId: { userId: ctx.user.id, courseId } } });
    if (!a || a.status === "CANCELLED") throw nf();
    const quizzes = await tx.quiz.findMany({ where: { courseId, status: "PUBLISHED" }, orderBy: { code: "asc" } });
    const out = [];
    for (const q of quizzes) {
      const atts = await tx.quizAttempt.findMany({ where: { quizId: q.id, userId: ctx.user.id }, orderBy: { attemptNo: "desc" }, select: { id: true, status: true, scorePct: true, passed: true, attemptNo: true } });
      out.push({ id: q.id, code: q.code, passScorePct: q.passScorePct, timeLimitSec: q.timeLimitSec, maxAttempts: q.maxAttempts, isFinalExam: q.isFinalExam,
        attempts: atts.map((x) => ({ id: x.id, status: x.status, scorePct: x.scorePct === null ? null : Number(x.scorePct), passed: x.passed, attemptNo: x.attemptNo })) });
    }
    return out;
  });
}

async function mandatoryLessonsDone(tx: Tx, userId: string, courseId: string): Promise<boolean> {
  const lessons = await tx.lesson.findMany({ where: { module: { courseId }, isMandatory: true, archivedAt: null, currentVersionId: { not: null } }, select: { id: true } });
  if (lessons.length === 0) return true;
  const done = await tx.lessonProgress.count({ where: { userId, status: "COMPLETED", lessonId: { in: lessons.map((l) => l.id) } } });
  return done === lessons.length;
}

export async function startAttempt(ctx: AuthContext, quizId: string, meta: ClientMeta) {
  gate(ctx); id.parse(quizId);
  await assertNotFrozen(ctx);
  return withScope(ctx.scope, async (tx) => {
    const quiz = await tx.quiz.findUnique({ where: { id: quizId }, include: { questions: { include: { question: { include: { translations: true, options: { orderBy: { sortOrder: "asc" }, select: { id: true } } } } } } } });
    if (!quiz || quiz.status !== "PUBLISHED" || !quiz.courseId) throw nf();
    const a = await tx.assignment.findUnique({ where: { userId_courseId: { userId: ctx.user.id, courseId: quiz.courseId } } });
    if (!a || a.status === "CANCELLED") throw nf();
    if (!(await mandatoryLessonsDone(tx, ctx.user.id, quiz.courseId))) throw new AppError("course_incomplete", 403);

    const now = new Date();
    const open = await tx.quizAttempt.findFirst({ where: { quizId, userId: ctx.user.id, status: "IN_PROGRESS" } });
    if (open) {
      if (!isExpired(open.deadlineAt, now)) return { attemptId: open.id, resumed: true };
      await finalize(tx, open.id, "EXPIRED", meta, ctx.user.id); // time ran out: grade what was saved
    }
    const prev = await tx.quizAttempt.findMany({ where: { quizId, userId: ctx.user.id }, orderBy: { attemptNo: "desc" }, select: { attemptNo: true, submittedAt: true } });
    const gateOk = canStartAttempt({ maxAttempts: quiz.maxAttempts, used: prev.length, cooldownSec: quiz.retakeCooldownSec, lastSubmittedAt: prev[0]?.submittedAt ?? null, now });
    if (!gateOk.ok) throw new AppError(gateOk.reason, 429, { retryAfterSec: gateOk.retryAfterSec });

    const cl = await countryLang(tx, ctx.user.id);
    const L = ctx.user.preferredLang as Lang;
    // Only published questions with a human-reviewed text in the learner's language chain are eligible.
    const eligible = quiz.questions.map((x) => x.question).filter((q) => q.status === "PUBLISHED" && !q.archivedAt
      && resolveContentLang(q.translations.map((t) => ({ ...t, lang: t.lang as Lang, status: t.status as TStatus })), { userLang: L, countryLang: cl, fallback: "en", allowMachine: allowMachine() }));
    if (eligible.length === 0 || (quiz.questionCount && eligible.length < quiz.questionCount)) throw new AppError("quiz_empty", 409);

    const seed = newToken();
    const plan = buildAttemptPlan(eligible.map((q) => ({ id: q.id, type: q.type as QType, weight: quiz.questions.find((x) => x.questionId === q.id)!.weight, optionIds: q.options.map((o) => o.id) })),
      { seed, count: quiz.questionCount, shuffleQuestions: quiz.shuffleQuestions, shuffleOptions: quiz.shuffleOptions });
    const at = await tx.quizAttempt.create({ data: { quizId, userId: ctx.user.id, attemptNo: (prev[0]?.attemptNo ?? 0) + 1, lang: L, shuffleSeed: seed, deadlineAt: deadlineFor(now, quiz.timeLimitSec),
      questions: { create: plan.map((p) => ({ questionId: p.questionId, position: p.position, optionOrder: p.optionOrder })) } } })
      .catch((e: { code?: string }) => { if (e?.code === "P2002") throw new AppError("rate_limited", 429); throw e; }); // double-click race → unique(quizId,userId,attemptNo)
    await audit(tx, { actorId: ctx.user.id, action: "attempt.start", entityType: "QuizAttempt", entityId: at.id, ip: meta.ip, userAgent: meta.userAgent, after: { quizId, attemptNo: at.attemptNo } });
    return { attemptId: at.id, resumed: false };
  });
}

/** NEVER selects isCorrect or explanations while the attempt is open. */
export async function getAttempt(ctx: AuthContext, attemptId: string, meta: ClientMeta) {
  gate(ctx); id.parse(attemptId);
  return withScope(ctx.scope, async (tx) => {
    let at = await tx.quizAttempt.findUnique({ where: { id: attemptId }, include: { quiz: true } });
    if (!at || at.userId !== ctx.user.id) throw nf();
    const now = new Date();
    if (at.status === "IN_PROGRESS" && isExpired(at.deadlineAt, now)) { await finalize(tx, at.id, "EXPIRED", meta, ctx.user.id); at = (await tx.quizAttempt.findUnique({ where: { id: attemptId }, include: { quiz: true } }))!; }
    const L = at.lang as Lang; const cl = await countryLang(tx, ctx.user.id);
    const rows = await tx.attemptQuestion.findMany({ where: { attemptId }, orderBy: { position: "asc" }, include: { selected: { select: { optionId: true } },
      question: { include: { translations: true, options: { include: { translations: true } } } } } });
    const open = at.status === "IN_PROGRESS";
    const questions = rows.map((r) => {
      const pick = resolveContentLang(r.question.translations.map((t) => ({ ...t, lang: t.lang as Lang, status: t.status as TStatus })), { userLang: L, countryLang: cl, fallback: "en", allowMachine: allowMachine() })?.tr
        ?? r.question.translations.find((t) => t.lang === "en")!;
      const txt = (o: (typeof r.question.options)[number]) => (o.translations.find((t) => t.lang === pick.lang) ?? o.translations.find((t) => t.lang === "en"))?.text ?? "";
      const byId = new Map(r.question.options.map((o) => [o.id, o]));
      const options = r.optionOrder.map((oid) => byId.get(oid)).filter(Boolean).map((o) => ({ id: o!.id, text: txt(o!), ...(open ? {} : { isCorrect: o!.isCorrect }) }));
      return { id: r.id, type: r.question.type, text: pick.text, options, selected: r.selected.map((s) => s.optionId),
        ...(open ? {} : { isCorrect: r.isCorrect, explanation: pick.explanation ?? null }) };
    });
    return { id: at.id, quizId: at.quizId, courseId: at.quiz.courseId, attemptNo: at.attemptNo, status: at.status, secondsLeft: open ? secondsLeft(at.deadlineAt, now) : null,
      timed: !!at.quiz.timeLimitSec, passScorePct: at.quiz.passScorePct, questions,
      result: open ? null : { scorePct: at.scorePct === null ? null : Number(at.scorePct), passed: at.passed } };
  });
}

export async function saveAnswer(ctx: AuthContext, attemptId: string, raw: unknown, meta: ClientMeta) {
  gate(ctx); id.parse(attemptId);
  const i = z.object({ attemptQuestionId: id, optionIds: z.array(id).max(8) }).parse(raw);
  return withScope(ctx.scope, async (tx) => {
    const at = await tx.quizAttempt.findUnique({ where: { id: attemptId } });
    if (!at || at.userId !== ctx.user.id) throw nf();
    if (at.status !== "IN_PROGRESS") throw new AppError("attempt_closed", 409);
    if (isExpired(at.deadlineAt, new Date())) { await finalize(tx, at.id, "EXPIRED", meta, ctx.user.id); throw new AppError("attempt_expired", 409); }
    const aq = await tx.attemptQuestion.findUnique({ where: { id: i.attemptQuestionId }, include: { question: { select: { type: true } } } });
    if (!aq || aq.attemptId !== attemptId) throw nf();
    const sel = validateSelection(aq.question.type as QType, aq.optionOrder, i.optionIds);
    await tx.attemptAnswerOption.deleteMany({ where: { attemptQuestionId: aq.id } });
    if (sel.length) await tx.attemptAnswerOption.createMany({ data: sel.map((optionId) => ({ attemptQuestionId: aq.id, optionId })) });
    return { ok: true };
  });
}

export async function submitAttempt(ctx: AuthContext, attemptId: string, meta: ClientMeta) {
  gate(ctx); id.parse(attemptId);
  return withScope(ctx.scope, async (tx) => {
    const at = await tx.quizAttempt.findUnique({ where: { id: attemptId } });
    if (!at || at.userId !== ctx.user.id) throw nf();
    if (at.status !== "IN_PROGRESS") return { already: true };
    await finalize(tx, attemptId, isExpired(at.deadlineAt, new Date()) ? "EXPIRED" : "SUBMITTED", meta, ctx.user.id);
    return { already: false };
  });
}

/** Grades on the server from stored selections. The client never sends — or receives — correctness before this runs. */
async function finalize(tx: Tx, attemptId: string, status: "SUBMITTED" | "EXPIRED", meta: ClientMeta, userId: string) {
  const at = await tx.quizAttempt.findUnique({ where: { id: attemptId }, include: { quiz: true } });
  if (!at || at.status !== "IN_PROGRESS") return;
  const rows = await tx.attemptQuestion.findMany({ where: { attemptId }, include: { selected: { select: { optionId: true } }, question: { include: { options: { select: { id: true, isCorrect: true } } } } } });
  const weights = new Map((await tx.quizQuestion.findMany({ where: { quizId: at.quizId } })).map((w) => [w.questionId, w.weight]));
  const graded = rows.map((r) => ({ id: r.id, weight: weights.get(r.questionId) ?? 1, correct: gradeQuestion(r.question.options.filter((o) => o.isCorrect).map((o) => o.id), r.selected.map((s) => s.optionId)) }));
  for (const g of graded) await tx.attemptQuestion.update({ where: { id: g.id }, data: { isCorrect: g.correct } });
  const sc = scoreAttempt(graded); const passed = isPassed(sc.pct, at.quiz.passScorePct);
  await tx.quizAttempt.update({ where: { id: attemptId }, data: { status, submittedAt: new Date(), scorePct: sc.pct, passed } });
  let certId: string | null = null;
  if (passed && at.quiz.isFinalExam && at.quiz.courseId) certId = await issueCertificate(tx, userId, at.quiz.courseId, at.quizId, attemptId, at.quiz.certValidityMonths);
  await audit(tx, { actorId: userId, action: "attempt.finish", entityType: "QuizAttempt", entityId: attemptId, ip: meta.ip, userAgent: meta.userAgent, after: { status, scorePct: sc.pct, passed, certificateId: certId } });
}

async function issueCertificate(tx: Tx, userId: string, courseId: string, quizId: string, attemptId: string, months: number | null): Promise<string> {
  const now = new Date(); const cc = await userCountryCode(tx, userId);
  for (let tries = 0; ; tries++) {
    const seq = (await tx.certificate.count({ where: { issuedAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)) } } })) + 1 + tries;
    try {
      const c = await tx.certificate.create({ data: { number: certificateNumber(cc, now.getUTCFullYear(), seq), userId, courseId, quizId, attemptId, expiresAt: months ? addMonths(now, months) : null } });
      return c.id;
    } catch (e) { if ((e as { code?: string })?.code !== "P2002" || tries > 5) throw e; }
  }
}

// ═════════════════ learner history, analysis, certificates ═════════════════
export async function myAttempts(ctx: AuthContext) {
  gate(ctx);
  return withScope(ctx.scope, async (tx) => {
    const r = await tx.quizAttempt.findMany({ where: { userId: ctx.user.id }, orderBy: { startedAt: "desc" }, take: 100, include: { quiz: { select: { code: true, passScorePct: true } } } });
    return r.map((a) => ({ id: a.id, quiz: a.quiz.code, attemptNo: a.attemptNo, status: a.status, startedAt: a.startedAt, submittedAt: a.submittedAt, scorePct: a.scorePct === null ? null : Number(a.scorePct), passed: a.passed }));
  });
}
/** "Mistakes analysis": the questions the learner missed most (texts only; correct answers stay in the per-attempt review). */
export async function myMistakes(ctx: AuthContext) {
  gate(ctx);
  return withScope(ctx.scope, async (tx) => {
    const rows = await tx.attemptQuestion.findMany({ where: { attempt: { userId: ctx.user.id, status: { in: ["SUBMITTED", "EXPIRED"] } }, isCorrect: { not: null } }, select: { questionId: true, isCorrect: true } });
    const top = missedQuestions(rows.map((r) => ({ questionId: r.questionId, correct: !!r.isCorrect }))).slice(0, 20);
    const qs = await tx.questionTranslation.findMany({ where: { questionId: { in: top.map((t) => t.questionId) }, lang: { in: [ctx.user.preferredLang as Lang, "en"] } } });
    return top.map((t) => ({ ...t, text: (qs.find((x) => x.questionId === t.questionId && x.lang === ctx.user.preferredLang) ?? qs.find((x) => x.questionId === t.questionId))?.text ?? "" }));
  });
}
export async function myCertificates(ctx: AuthContext) {
  gate(ctx);
  return withScope(ctx.scope, async (tx) => {
    const r = await tx.certificate.findMany({ where: { userId: ctx.user.id }, orderBy: { issuedAt: "desc" }, include: { course: { select: { slug: true, translations: true, fallbackLang: true } } } });
    const now = new Date();
    return r.map((c) => ({ id: c.id, number: c.number, issuedAt: c.issuedAt, expiresAt: c.expiresAt, state: certState(c, now),
      course: c.course.translations.find((t) => t.lang === ctx.user.preferredLang)?.title ?? c.course.translations.find((t) => t.lang === c.course.fallbackLang)?.title ?? c.course.slug }));
  });
}
export async function revokeCertificate(ctx: AuthContext, certId: string, raw: unknown, meta: ClientMeta) {
  gate(ctx); id.parse(certId); const { reason } = z.object({ reason: z.string().trim().min(10).max(500) }).parse(raw);
  return withScope(ctx.scope, async (tx) => {
    const c = await tx.certificate.findUnique({ where: { id: certId } });
    if (!c) throw nf();
    const e = await tx.employment.findFirst({ where: { userId: c.userId }, orderBy: { hiredAt: "desc" } });
    if (!e || !can(ctx.grants, "user:manage", { countryId: e.countryId })) throw nf();
    await assertNotFrozen(ctx, e.countryId);
    if (c.revokedAt) throw new AppError("already_in_state", 409);
    await tx.certificate.update({ where: { id: certId }, data: { revokedAt: new Date(), revokeReason: reason } });
    await audit(tx, { actorId: ctx.user.id, action: "certificate.revoke", entityType: "Certificate", entityId: certId, countryId: e.countryId, ip: meta.ip, userAgent: meta.userAgent, after: { reason } });
    return { ok: true };
  });
}

export async function getQuizEditor(ctx: AuthContext, quizId: string) {
  gate(ctx); id.parse(quizId);
  const quiz = await prisma.quiz.findUnique({ where: { id: quizId }, include: { questions: { select: { questionId: true } }, course: { select: { slug: true } } } });
  if (!quiz || !visibleCountry(ctx, quiz.countryId)) throw nf();
  need(ctx, "quiz:manage", quiz.countryId);
  const candidates = await prisma.question.findMany({ where: { status: "PUBLISHED", archivedAt: null, OR: quiz.countryId ? [{ countryId: null }, { countryId: quiz.countryId }] : [{ countryId: null }] }, orderBy: { code: "asc" }, take: 500,
    include: { translations: { where: { lang: "en" }, select: { text: true } } } });
  return { quiz, selected: quiz.questions.map((x) => x.questionId), candidates: candidates.map((c) => ({ id: c.id, code: c.code, area: c.area, text: c.translations[0]?.text ?? c.code })) };
}
