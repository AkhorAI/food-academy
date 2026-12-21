import { z } from "zod";
import { prisma, withScope, type Tx } from "../../lib/db.ts";
import { audit } from "../../lib/audit.ts";
import { AppError, forbidden } from "../../lib/errors.ts";
import { can } from "../../lib/rbac/permissions.ts";
import { getEnv } from "../../lib/env.ts";
import type { AuthContext, ClientMeta } from "../../lib/security/session.ts";
import { assertNotFrozen } from "../platform/freeze.ts";
import { resolveContentLang, type Lang, type TStatus } from "../../lib/content/workflow.ts";
import { wordCount, mediaIdsOf, type Block } from "../../lib/content/blocks.ts";
import { canComplete, computeStates, courseProgress, creditSeconds, minSecondsFor } from "../../lib/learning/progress.ts";

const id = z.string().min(8).max(64);
const gate = (ctx: AuthContext) => { if (ctx.gate !== "ok") throw new AppError("session_incomplete", 403); };
const nf = () => new AppError("not_found", 404);
const allowMachine = () => getEnv().ALLOW_MACHINE_TRANSLATIONS === "true";

async function countryLangOf(tx: Tx, userId: string): Promise<Lang | null> {
  const e = await tx.employment.findFirst({ where: { userId, endedAt: null }, include: { country: { select: { defaultLang: true } } } });
  return (e?.country.defaultLang as Lang) ?? null;
}
const pickTitle = (trs: { lang: string; title: string; status: string }[], userLang: Lang, countryLang: Lang | null, fallback: Lang) =>
  resolveContentLang(trs.map((t) => ({ ...t, lang: t.lang as Lang, status: t.status as TStatus })), { userLang, countryLang, fallback, allowMachine: allowMachine() })?.tr.title
  ?? trs.find((t) => t.lang === fallback)?.title ?? "";

async function requireAssignment(tx: Tx, userId: string, courseId: string) {
  const a = await tx.assignment.findUnique({ where: { userId_courseId: { userId, courseId } } });
  if (!a || a.status === "CANCELLED") throw nf();
  return a;
}

/** Everything the learner needs to know about a course: structure, lock states, progress. Answers/blocks are NOT included. */
async function courseState(tx: Tx, userId: string, courseId: string) {
  const course = await tx.course.findUnique({ where: { id: courseId }, include: { translations: true,
    modules: { where: { archivedAt: null }, orderBy: { sortOrder: "asc" }, include: { translations: true,
      lessons: { where: { archivedAt: null, currentVersionId: { not: null } }, orderBy: { sortOrder: "asc" }, include: { requires: true, currentVersion: { include: { translations: { select: { lang: true, title: true, status: true } } } } } } } } } });
  if (!course || course.status !== "PUBLISHED") throw nf();
  const lessons = course.modules.flatMap((m) => m.lessons);
  const prog = await tx.lessonProgress.findMany({ where: { userId, lessonId: { in: lessons.map((l) => l.id) } } });
  const completed = new Set(prog.filter((p) => p.status === "COMPLETED").map((p) => p.lessonId));
  const started = new Set(prog.filter((p) => p.status === "IN_PROGRESS").map((p) => p.lessonId));
  const nodes = lessons.map((l) => ({ id: l.id, isMandatory: l.isMandatory, requires: l.requires.map((r) => r.requiresLessonId) }));
  return { course, lessons, nodes, states: computeStates(nodes, completed, started), progress: courseProgress(nodes, completed) };
}

export async function myCourses(ctx: AuthContext) {
  gate(ctx);
  return withScope(ctx.scope, async (tx) => {
    const as = await tx.assignment.findMany({ where: { userId: ctx.user.id, status: { not: "CANCELLED" } }, include: { course: { include: { translations: true } } }, orderBy: { createdAt: "asc" } });
    const cl = await countryLangOf(tx, ctx.user.id);
    const out = [];
    for (const a of as) {
      if (a.course.status !== "PUBLISHED") continue;
      const st = await courseState(tx, ctx.user.id, a.courseId);
      out.push({ courseId: a.courseId, title: pickTitle(a.course.translations, ctx.user.preferredLang as Lang, cl, a.course.fallbackLang as Lang), area: a.course.area, dueAt: a.dueAt, status: a.status, ...st.progress });
    }
    return out;
  });
}

export async function getCourseForLearner(ctx: AuthContext, courseId: string) {
  gate(ctx); id.parse(courseId);
  return withScope(ctx.scope, async (tx) => {
    await requireAssignment(tx, ctx.user.id, courseId);
    const { course, states, progress } = await courseState(tx, ctx.user.id, courseId);
    const cl = await countryLangOf(tx, ctx.user.id); const ul = ctx.user.preferredLang as Lang; const fb = course.fallbackLang as Lang;
    return { id: course.id, title: pickTitle(course.translations, ul, cl, fb), progress,
      modules: course.modules.map((m) => ({ id: m.id, title: pickTitle(m.translations, ul, cl, fb),
        lessons: m.lessons.map((l) => ({ id: l.id, isMandatory: l.isMandatory, state: states.get(l.id)!, title: pickTitle(l.currentVersion!.translations, ul, cl, fb) })) })) };
  });
}

/** Locked lessons are refused HERE, on the server — hiding the button in the UI is cosmetic only. */
export async function getLesson(ctx: AuthContext, lessonId: string) {
  gate(ctx); id.parse(lessonId);
  return withScope(ctx.scope, async (tx) => {
    const l = await tx.lesson.findUnique({ where: { id: lessonId }, include: { module: { include: { course: true } } } });
    if (!l || !l.currentVersionId) throw nf();
    const courseId = l.module.courseId;
    await requireAssignment(tx, ctx.user.id, courseId);
    const { states, nodes } = await courseState(tx, ctx.user.id, courseId);
    const state = states.get(l.id);
    if (!state) throw nf();
    if (state === "LOCKED") throw new AppError("lesson_locked", 403);
    const v = await tx.lessonVersion.findUnique({ where: { id: l.currentVersionId }, include: { translations: true } });
    if (!v) throw nf();
    const cl = await countryLangOf(tx, ctx.user.id);
    const hit = resolveContentLang(v.translations.map((t) => ({ ...t, lang: t.lang as Lang, status: t.status as TStatus })), { userLang: ctx.user.preferredLang as Lang, countryLang: cl, fallback: l.module.course.fallbackLang as Lang, allowMachine: allowMachine() });
    if (!hit) throw nf();
    const blocks = hit.tr.blocks as unknown as Block[];
    if (state !== "COMPLETED") {
      await tx.lessonProgress.upsert({ where: { userId_lessonId: { userId: ctx.user.id, lessonId: l.id } },
        create: { userId: ctx.user.id, lessonId: l.id, lessonVersionId: v.id, status: "IN_PROGRESS", startedAt: new Date(), lastBeatAt: new Date() },
        update: { lastBeatAt: new Date() } });
    }
    const idx = nodes.findIndex((n) => n.id === l.id);
    return { id: l.id, courseId, title: hit.tr.title, lang: hit.tr.lang, usedFallback: hit.usedFallback, blocks, state: state === "COMPLETED" ? "COMPLETED" : "IN_PROGRESS",
      minSeconds: minSecondsFor(wordCount(blocks), mediaIdsOf(blocks).length), nextLessonId: nodes[idx + 1]?.id ?? null };
  });
}

/** Time credit is derived from server timestamps — a client cannot claim more time than really passed. */
export async function heartbeat(ctx: AuthContext, lessonId: string, claimed: number) {
  gate(ctx); id.parse(lessonId);
  const c = z.number().int().min(0).max(60).parse(claimed);
  return withScope(ctx.scope, async (tx) => {
    const p = await tx.lessonProgress.findUnique({ where: { userId_lessonId: { userId: ctx.user.id, lessonId } } });
    if (!p || p.status === "COMPLETED") return { secondsSpent: p?.secondsSpent ?? 0 };
    const now = new Date();
    const add = creditSeconds(c, p.lastBeatAt, now);
    const u = await tx.lessonProgress.update({ where: { id: p.id }, data: { secondsSpent: { increment: add }, lastBeatAt: now } });
    return { secondsSpent: u.secondsSpent };
  });
}

export async function completeLesson(ctx: AuthContext, lessonId: string, meta: ClientMeta) {
  gate(ctx); id.parse(lessonId);
  return withScope(ctx.scope, async (tx) => {
    const l = await tx.lesson.findUnique({ where: { id: lessonId }, include: { module: true } });
    if (!l || !l.currentVersionId) throw nf();
    await requireAssignment(tx, ctx.user.id, l.module.courseId);
    const { states, nodes } = await courseState(tx, ctx.user.id, l.module.courseId);
    if (states.get(l.id) === "LOCKED" || !states.has(l.id)) throw new AppError("lesson_locked", 403);
    const p = await tx.lessonProgress.findUnique({ where: { userId_lessonId: { userId: ctx.user.id, lessonId } } });
    if (!p) throw new AppError("too_fast", 409);
    if (p.status === "COMPLETED") return { done: true, courseFinished: false };
    const v = await tx.lessonVersion.findUnique({ where: { id: p.lessonVersionId }, include: { translations: true } });
    const words = Math.max(0, ...(v?.translations ?? []).map((t) => wordCount(t.blocks as unknown as Block[])));
    const media = Math.max(0, ...(v?.translations ?? []).map((t) => mediaIdsOf(t.blocks as unknown as Block[]).length));
    if (!canComplete(p.secondsSpent, minSecondsFor(words, media))) throw new AppError("too_fast", 409);
    await tx.lessonProgress.update({ where: { id: p.id }, data: { status: "COMPLETED", completedAt: new Date() } });
    const after = courseProgress(nodes, new Set([...nodes.filter((n) => states.get(n.id) === "COMPLETED").map((n) => n.id), lessonId]));
    await tx.assignment.update({ where: { userId_courseId: { userId: ctx.user.id, courseId: l.module.courseId } }, data: after.finished ? { status: "COMPLETED", completedAt: new Date() } : { status: "IN_PROGRESS" } });
    await audit(tx, { actorId: ctx.user.id, action: "lesson.complete", entityType: "Lesson", entityId: lessonId, ip: meta.ip, userAgent: meta.userAgent, after: { seconds: p.secondsSpent } });
    return { done: true, courseFinished: after.finished };
  });
}

// ───────────── assignment by managers ─────────────
const assignSchema = z.object({ userId: id, courseId: id, dueAt: z.string().refine((s) => !Number.isNaN(Date.parse(s))).transform((s) => new Date(s)).optional() });

export async function assignCourse(ctx: AuthContext, raw: unknown, meta: ClientMeta) {
  gate(ctx); const i = assignSchema.parse(raw);
  return withScope(ctx.scope, async (tx) => {
    const emp = await tx.employment.findFirst({ where: { userId: i.userId, endedAt: null }, include: { restaurant: true } });
    if (!emp) throw nf(); // not visible (RLS) or no active employment
    if (!can(ctx.grants, "course:assign", { countryId: emp.countryId, regionId: emp.restaurant.regionId, restaurantId: emp.restaurantId })) throw nf();
    await assertNotFrozen(ctx, emp.countryId);
    const c = await tx.course.findUnique({ where: { id: i.courseId } });
    if (!c || c.status !== "PUBLISHED" || !(c.countryId === null || c.countryId === emp.countryId)) throw nf();
    const a = await tx.assignment.upsert({ where: { userId_courseId: { userId: i.userId, courseId: i.courseId } },
      create: { userId: i.userId, courseId: i.courseId, assignedById: ctx.user.id, source: "MANUAL", dueAt: i.dueAt },
      update: { status: "ASSIGNED", dueAt: i.dueAt, assignedById: ctx.user.id, completedAt: null } });
    await audit(tx, { actorId: ctx.user.id, action: "assignment.create", entityType: "Assignment", entityId: a.id, countryId: emp.countryId, restaurantId: emp.restaurantId, ip: meta.ip, userAgent: meta.userAgent, after: { userId: i.userId, courseId: i.courseId } });
    return { id: a.id };
  });
}

export async function cancelAssignment(ctx: AuthContext, assignmentId: string, meta: ClientMeta) {
  gate(ctx); id.parse(assignmentId);
  return withScope(ctx.scope, async (tx) => {
    const a = await tx.assignment.findUnique({ where: { id: assignmentId } });
    if (!a) throw nf();
    const emp = await tx.employment.findFirst({ where: { userId: a.userId, endedAt: null }, include: { restaurant: true } });
    if (!emp || !can(ctx.grants, "course:assign", { countryId: emp.countryId, regionId: emp.restaurant.regionId, restaurantId: emp.restaurantId })) throw nf();
    await assertNotFrozen(ctx, emp.countryId);
    await tx.assignment.update({ where: { id: a.id }, data: { status: "CANCELLED" } }); // history kept
    await audit(tx, { actorId: ctx.user.id, action: "assignment.cancel", entityType: "Assignment", entityId: a.id, countryId: emp.countryId, restaurantId: emp.restaurantId, ip: meta.ip, userAgent: meta.userAgent });
    return { ok: true };
  });
}

// ───────────── position → course programmes ─────────────
export async function listPrograms(ctx: AuthContext) {
  gate(ctx);
  if (!ctx.grants.some((g) => g.role === "OWNER" || g.role === "TRAINING_MANAGER" || g.role === "COUNTRY_CEO")) throw forbidden();
  const [positions, courses, tpl] = await Promise.all([
    prisma.position.findMany({ orderBy: { code: "asc" } }),
    prisma.course.findMany({ where: { status: "PUBLISHED", ...(ctx.scope.isGlobal ? {} : { OR: [{ countryId: null }, { countryId: { in: ctx.scope.countryIds } }] }) }, include: { translations: true }, orderBy: { slug: "asc" } }),
    prisma.programTemplate.findMany() ]);
  return { positions, courses: courses.map((c) => ({ id: c.id, slug: c.slug, title: c.translations.find((t) => t.lang === c.fallbackLang)?.title ?? c.slug })), templates: tpl };
}

const programSchema = z.object({ positionId: id, courseId: id, isMandatory: z.boolean().default(true), dueInDays: z.number().int().min(1).max(365).nullable().default(null) });
export async function setProgram(ctx: AuthContext, raw: unknown, on: boolean, meta: ClientMeta) {
  gate(ctx); const i = programSchema.parse(raw);
  if (!ctx.grants.some((g) => g.role === "OWNER" || (g.role === "TRAINING_MANAGER" && g.scopeType === "GLOBAL"))) throw forbidden(); // templates are global
  await assertNotFrozen(ctx);
  return prisma.$transaction(async (tx) => {
    const [p, c] = await Promise.all([tx.position.findUnique({ where: { id: i.positionId } }), tx.course.findUnique({ where: { id: i.courseId } })]);
    if (!p || !c) throw nf();
    if (on) await tx.programTemplate.upsert({ where: { positionId_courseId: { positionId: i.positionId, courseId: i.courseId } }, create: { positionId: i.positionId, courseId: i.courseId, isMandatory: i.isMandatory, dueInDays: i.dueInDays }, update: { isMandatory: i.isMandatory, dueInDays: i.dueInDays } });
    else await tx.programTemplate.deleteMany({ where: { positionId: i.positionId, courseId: i.courseId } });
    await audit(tx, { actorId: ctx.user.id, action: on ? "program.set" : "program.remove", entityType: "ProgramTemplate", entityId: `${i.positionId}:${i.courseId}`, ip: meta.ip, userAgent: meta.userAgent });
    return { ok: true };
  });
}
