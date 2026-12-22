import { z } from "zod";
import { prisma, type Tx } from "../../lib/db.ts";
import { audit } from "../../lib/audit.ts";
import { AppError, forbidden } from "../../lib/errors.ts";
import { can, type Permission } from "../../lib/rbac/permissions.ts";
import type { AuthContext, ClientMeta } from "../../lib/security/session.ts";
import { assertNotFrozen } from "../platform/freeze.ts";
import { LANGS } from "../../lib/i18n/config.ts";
import { validateBlocks, translationCoverage, type Block } from "../../lib/content/blocks.ts";
import { checkTransition, isEditable, publishCheck, type ContentStatus, type Lang, type TStatus } from "../../lib/content/workflow.ts";
import { wouldCreateCycle } from "../../lib/learning/progress.ts";

const id = z.string().min(8).max(64);
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(80);
const title = z.string().trim().min(1).max(200);
const lang = z.enum(LANGS);
const AREAS = ["GENERAL", "QUALITY", "SERVICE", "CLEANLINESS", "PROFIT", "PEOPLE", "PROMOTION"] as const;

const courseSchema = z.object({ slug, title, area: z.enum(AREAS).default("GENERAL"), countryId: id.nullable().default(null), fallbackLang: lang.default("en") });
const moduleSchema = z.object({ courseId: id, slug, title });
const lessonSchema = z.object({ moduleId: id, slug, title, isMandatory: z.boolean().default(true) });
const saveSchema = z.object({ lang, title, blocks: z.array(z.unknown()).max(400) });

const gate = (ctx: AuthContext) => { if (ctx.gate !== "ok") throw new AppError("session_incomplete", 403); };
const nf = () => new AppError("not_found", 404);
const need = (ctx: AuthContext, p: Permission, countryId: string | null) => { if (!can(ctx.grants, p, { countryId })) throw forbidden(); };
async function unique<T>(fn: () => Promise<T>, code = "slug_exists"): Promise<T> {
  try { return await fn(); } catch (e) { if ((e as { code?: string })?.code === "P2002") throw new AppError(code, 409); throw e; }
}
/** Course visible to the caller: global courses (countryId null) or their own country's. Foreign → 404. */
function courseVisible(ctx: AuthContext, c: { countryId: string | null }) {
  return c.countryId === null || ctx.scope.isGlobal || ctx.scope.countryIds.includes(c.countryId);
}

async function lessonChain(tx: Tx, ctx: AuthContext, lessonId: string) {
  const l = await tx.lesson.findUnique({ where: { id: lessonId }, include: { module: { include: { course: true } } } });
  if (!l || !courseVisible(ctx, l.module.course)) throw nf();
  return { lesson: l, course: l.module.course };
}
async function versionChain(tx: Tx, ctx: AuthContext, versionId: string) {
  const v = await tx.lessonVersion.findUnique({ where: { id: versionId }, include: { translations: true } });
  if (!v) throw nf();
  const { lesson, course } = await lessonChain(tx, ctx, v.lessonId);
  return { v, lesson, course };
}

// ───────────── structure ─────────────
export async function listCourses(ctx: AuthContext) {
  gate(ctx);
  const where = ctx.scope.isGlobal ? {} : { OR: [{ countryId: null }, { countryId: { in: ctx.scope.countryIds } }] };
  return prisma.course.findMany({ where: { ...where, archivedAt: null }, orderBy: [{ sortOrder: "asc" }, { slug: "asc" }],
    include: { translations: { select: { lang: true, title: true } }, _count: { select: { modules: true } } } });
}

export async function createCourse(ctx: AuthContext, raw: unknown, meta: ClientMeta) {
  gate(ctx); const i = courseSchema.parse(raw);
  need(ctx, "content:write", i.countryId); await assertNotFrozen(ctx, i.countryId);
  return prisma.$transaction(async (tx) => {
    const c = await unique(() => tx.course.create({ data: { slug: i.slug, area: i.area, countryId: i.countryId, fallbackLang: i.fallbackLang,
      translations: { create: { lang: i.fallbackLang, title: i.title, status: "DRAFT" } } } }));
    await audit(tx, { actorId: ctx.user.id, action: "course.create", entityType: "Course", entityId: c.id, countryId: i.countryId, ip: meta.ip, userAgent: meta.userAgent, after: { slug: i.slug } });
    return c;
  });
}

export async function getCourseTree(ctx: AuthContext, courseId: string) {
  gate(ctx);
  const c = await prisma.course.findUnique({ where: { id: courseId }, include: {
    translations: true,
    modules: { where: { archivedAt: null }, orderBy: { sortOrder: "asc" }, include: { translations: true,
      lessons: { where: { archivedAt: null }, orderBy: { sortOrder: "asc" }, include: {
        requires: true,
        currentVersion: { select: { versionNo: true, status: true } },
        versions: { orderBy: { versionNo: "desc" }, take: 1, select: { id: true, versionNo: true, status: true, translations: { select: { lang: true, title: true, status: true } } } } } } } } } });
  if (!c || !courseVisible(ctx, c)) throw nf();
  return c;
}

export async function addModule(ctx: AuthContext, raw: unknown, meta: ClientMeta) {
  gate(ctx); const i = moduleSchema.parse(raw);
  return prisma.$transaction(async (tx) => {
    const c = await tx.course.findUnique({ where: { id: i.courseId } });
    if (!c || !courseVisible(ctx, c)) throw nf();
    need(ctx, "content:write", c.countryId); await assertNotFrozen(ctx, c.countryId);
    const n = await tx.module.count({ where: { courseId: c.id } });
    const m = await unique(() => tx.module.create({ data: { courseId: c.id, slug: i.slug, sortOrder: n, translations: { create: { lang: c.fallbackLang, title: i.title } } } }));
    await audit(tx, { actorId: ctx.user.id, action: "module.create", entityType: "Module", entityId: m.id, countryId: c.countryId, ip: meta.ip, userAgent: meta.userAgent });
    return m;
  });
}

export async function addLesson(ctx: AuthContext, raw: unknown, meta: ClientMeta) {
  gate(ctx); const i = lessonSchema.parse(raw);
  return prisma.$transaction(async (tx) => {
    const m = await tx.module.findUnique({ where: { id: i.moduleId }, include: { course: true } });
    if (!m || !courseVisible(ctx, m.course)) throw nf();
    need(ctx, "content:write", m.course.countryId); await assertNotFrozen(ctx, m.course.countryId);
    const n = await tx.lesson.count({ where: { moduleId: m.id } });
    const l = await unique(() => tx.lesson.create({ data: { moduleId: m.id, slug: i.slug, sortOrder: n, isMandatory: i.isMandatory } }));
    const v = await tx.lessonVersion.create({ data: { lessonId: l.id, versionNo: 1, authorId: ctx.user.id,
      translations: { create: { lang: m.course.fallbackLang, title: i.title, blocks: [] } } } });
    await audit(tx, { actorId: ctx.user.id, action: "lesson.create", entityType: "Lesson", entityId: l.id, countryId: m.course.countryId, ip: meta.ip, userAgent: meta.userAgent, after: { versionId: v.id } });
    return { lessonId: l.id, versionId: v.id };
  });
}

// ───────────── editing ─────────────
export async function getLessonEditor(ctx: AuthContext, lessonId: string, versionId?: string) {
  gate(ctx);
  return prisma.$transaction(async (tx) => {
    const { lesson, course } = await lessonChain(tx, ctx, lessonId);
    const versions = await tx.lessonVersion.findMany({ where: { lessonId }, orderBy: { versionNo: "desc" }, select: { id: true, versionNo: true, status: true, reviewNote: true, authorId: true, publishedAt: true } });
    const cur = versions.find((v) => v.id === versionId) ?? versions[0];
    if (!cur) throw nf();
    const translations = await tx.lessonVersionTranslation.findMany({ where: { lessonVersionId: cur.id } });
    const src = translations.find((t) => t.lang === course.fallbackLang);
    const coverage = Object.fromEntries(translations.map((t) => [t.lang, translationCoverage((src?.blocks as Block[]) ?? [], (t.blocks as Block[]) ?? [])]));
    return { lesson: { id: lesson.id, slug: lesson.slug, isMandatory: lesson.isMandatory }, course: { id: course.id, fallbackLang: course.fallbackLang, countryId: course.countryId }, versions, version: cur, translations, coverage,
      canEdit: isEditable(cur.status as ContentStatus) && can(ctx.grants, "content:write", { countryId: course.countryId }) };
  });
}

export async function saveTranslation(ctx: AuthContext, versionId: string, raw: unknown, meta: ClientMeta) {
  gate(ctx); const i = saveSchema.parse(raw);
  const blocks = validateBlocks(i.blocks, { allowEmpty: true });
  return prisma.$transaction(async (tx) => {
    const { v, course } = await versionChain(tx, ctx, versionId);
    need(ctx, "content:write", course.countryId); await assertNotFrozen(ctx, course.countryId);
    if (!isEditable(v.status as ContentStatus)) throw new AppError("not_editable", 409);
    // any edit drops the translation back to DRAFT — a human must re-review it
    await tx.lessonVersionTranslation.upsert({
      where: { lessonVersionId_lang: { lessonVersionId: versionId, lang: i.lang } },
      create: { lessonVersionId: versionId, lang: i.lang, title: i.title, blocks: blocks as object[], status: "DRAFT" },
      update: { title: i.title, blocks: blocks as object[], status: "DRAFT" } });
    await audit(tx, { actorId: ctx.user.id, action: "lesson.translation.save", entityType: "LessonVersion", entityId: versionId, countryId: course.countryId, ip: meta.ip, userAgent: meta.userAgent, after: { lang: i.lang, blocks: blocks.length } });
    return { ok: true };
  });
}

/** Creates the next version as a DRAFT copy of the latest one (published versions are immutable). */
export async function startNewVersion(ctx: AuthContext, lessonId: string, meta: ClientMeta) {
  gate(ctx);
  return prisma.$transaction(async (tx) => {
    const { course } = await lessonChain(tx, ctx, lessonId);
    need(ctx, "content:write", course.countryId); await assertNotFrozen(ctx, course.countryId);
    const last = await tx.lessonVersion.findFirst({ where: { lessonId }, orderBy: { versionNo: "desc" }, include: { translations: true } });
    if (!last) throw nf();
    if (last.status === "DRAFT" || last.status === "IN_REVIEW" || last.status === "APPROVED") throw new AppError("bad_transition", 409);
    const v = await tx.lessonVersion.create({ data: { lessonId, versionNo: last.versionNo + 1, authorId: ctx.user.id,
      translations: { create: last.translations.map((t) => ({ lang: t.lang, title: t.title, blocks: t.blocks as object[], status: "DRAFT" as TStatus })) } } });
    await audit(tx, { actorId: ctx.user.id, action: "lesson.version.create", entityType: "LessonVersion", entityId: v.id, countryId: course.countryId, ip: meta.ip, userAgent: meta.userAgent });
    return { versionId: v.id };
  });
}

// ───────────── workflow ─────────────
type Step = "submit" | "approve" | "reject" | "publish" | "archive";
const STEP: Record<Step, { to: ContentStatus; perm: Permission }> = {
  submit: { to: "IN_REVIEW", perm: "content:write" },
  approve: { to: "APPROVED", perm: "content:review" },
  reject: { to: "DRAFT", perm: "content:review" },
  publish: { to: "PUBLISHED", perm: "content:publish" },
  archive: { to: "ARCHIVED", perm: "content:publish" },
};

export async function transitionVersion(ctx: AuthContext, versionId: string, step: Step, note: string | undefined, meta: ClientMeta) {
  gate(ctx);
  const s = STEP[step]; if (!s) throw new AppError("validation_error", 400);
  if (step === "reject" && (!note || note.trim().length < 5)) throw new AppError("reason_required", 400);
  return prisma.$transaction(async (tx) => {
    const { v, lesson, course } = await versionChain(tx, ctx, versionId);
    need(ctx, s.perm, course.countryId); await assertNotFrozen(ctx, course.countryId);
    checkTransition({ from: v.status as ContentStatus, to: s.to, actorId: ctx.user.id, authorId: v.authorId });
    if (step === "submit") {
      const fb = v.translations.find((t) => t.lang === course.fallbackLang);
      if (!fb || !fb.title.trim() || ((fb.blocks as unknown[]) ?? []).length === 0) throw new AppError("fallback_missing", 409);
    }
    if (step === "publish") {
      publishCheck(v.translations.map((t) => ({ lang: t.lang as Lang, status: t.status as TStatus, title: t.title, blockCount: ((t.blocks as unknown[]) ?? []).length })), course.fallbackLang as Lang);
    }
    const now = new Date();
    const data: Record<string, unknown> = { status: s.to };
    if (step === "submit") { data.submittedAt = now; data.reviewNote = null; }
    if (step === "approve" || step === "reject") { data.reviewerId = ctx.user.id; data.reviewedAt = now; if (note) data.reviewNote = note.trim().slice(0, 1000); }
    if (step === "publish") {
      data.publishedAt = now;
      if (lesson.currentVersionId && lesson.currentVersionId !== v.id) await tx.lessonVersion.update({ where: { id: lesson.currentVersionId }, data: { status: "ARCHIVED" } });
    }
    await tx.lessonVersion.update({ where: { id: v.id }, data });
    if (step === "publish") await tx.lesson.update({ where: { id: lesson.id }, data: { currentVersionId: v.id } });
    await audit(tx, { actorId: ctx.user.id, action: `lesson.version.${step}`, entityType: "LessonVersion", entityId: v.id, countryId: course.countryId, ip: meta.ip, userAgent: meta.userAgent, before: { status: v.status }, after: { status: s.to } });
    return { status: s.to };
  });
}

/** Reviewer marks one language as human-reviewed (only then do learners see it). Reviewing never edits the text. */
export async function setTranslationStatus(ctx: AuthContext, versionId: string, l: string, status: string, meta: ClientMeta) {
  gate(ctx);
  const lg = lang.parse(l); const st = z.enum(["DRAFT", "REVIEWED", "APPROVED"]).parse(status);
  return prisma.$transaction(async (tx) => {
    const { v, course } = await versionChain(tx, ctx, versionId);
    need(ctx, "content:review", course.countryId); await assertNotFrozen(ctx, course.countryId);
    if (v.status === "ARCHIVED") throw new AppError("not_editable", 409);
    if (v.authorId === ctx.user.id && st !== "DRAFT") throw new AppError("four_eyes", 403);
    const t = await tx.lessonVersionTranslation.findUnique({ where: { lessonVersionId_lang: { lessonVersionId: versionId, lang: lg } } });
    if (!t) throw nf();
    await tx.lessonVersionTranslation.update({ where: { lessonVersionId_lang: { lessonVersionId: versionId, lang: lg } }, data: { status: st } });
    await audit(tx, { actorId: ctx.user.id, action: "lesson.translation.status", entityType: "LessonVersion", entityId: versionId, countryId: course.countryId, ip: meta.ip, userAgent: meta.userAgent, before: { lang: lg, status: t.status }, after: { lang: lg, status: st } });
    return { ok: true };
  });
}

export async function reviewQueue(ctx: AuthContext) {
  gate(ctx);
  if (!ctx.grants.some((g) => ["OWNER", "COUNTRY_CEO", "CONTENT_REVIEWER"].includes(g.role))) throw forbidden();
  const rows = await prisma.lessonVersion.findMany({ where: { status: { in: ["IN_REVIEW", "APPROVED"] } }, orderBy: { submittedAt: "asc" }, take: 200,
    include: { lesson: { include: { module: { include: { course: true } } } }, translations: { select: { lang: true, title: true, status: true } } } });
  return rows.filter((r) => courseVisible(ctx, r.lesson.module.course) && can(ctx.grants, "content:review", { countryId: r.lesson.module.course.countryId }));
}

// ───────────── prerequisites ─────────────
export async function setPrerequisite(ctx: AuthContext, lessonId: string, requiresId: string, on: boolean, meta: ClientMeta) {
  gate(ctx); id.parse(lessonId); id.parse(requiresId);
  return prisma.$transaction(async (tx) => {
    const { lesson, course } = await lessonChain(tx, ctx, lessonId);
    need(ctx, "content:write", course.countryId); await assertNotFrozen(ctx, course.countryId);
    const other = await tx.lesson.findUnique({ where: { id: requiresId }, include: { module: true } });
    if (!other || other.module.courseId !== course.id) throw nf();
    if (on) {
      const all = await tx.lessonPrerequisite.findMany({ where: { lesson: { module: { courseId: course.id } } } });
      const edges = new Map<string, string[]>();
      for (const e of all) edges.set(e.lessonId, [...(edges.get(e.lessonId) ?? []), e.requiresLessonId]);
      if (wouldCreateCycle(edges, lesson.id, requiresId)) throw new AppError("cycle", 409);
      await tx.lessonPrerequisite.upsert({ where: { lessonId_requiresLessonId: { lessonId, requiresLessonId: requiresId } }, create: { lessonId, requiresLessonId: requiresId }, update: {} });
    } else {
      await tx.lessonPrerequisite.deleteMany({ where: { lessonId, requiresLessonId: requiresId } });
    }
    await audit(tx, { actorId: ctx.user.id, action: on ? "lesson.prereq.add" : "lesson.prereq.remove", entityType: "Lesson", entityId: lessonId, countryId: course.countryId, ip: meta.ip, userAgent: meta.userAgent, after: { requiresId } });
    return { ok: true };
  });
}

/** A course becomes visible to learners only when it has at least one published lesson and is explicitly published. */
export async function setCourseStatus(ctx: AuthContext, courseId: string, status: "PUBLISHED" | "ARCHIVED", meta: ClientMeta) {
  gate(ctx); id.parse(courseId); z.enum(["PUBLISHED", "ARCHIVED"]).parse(status);
  return prisma.$transaction(async (tx) => {
    const c = await tx.course.findUnique({ where: { id: courseId } });
    if (!c || !courseVisible(ctx, c)) throw nf();
    need(ctx, "content:publish", c.countryId); await assertNotFrozen(ctx, c.countryId);
    if (status === "PUBLISHED") {
      const n = await tx.lesson.count({ where: { module: { courseId }, currentVersionId: { not: null } } });
      if (n === 0) throw new AppError("fallback_missing", 409);
    }
    await tx.course.update({ where: { id: courseId }, data: { status, archivedAt: status === "ARCHIVED" ? new Date() : null } });
    await audit(tx, { actorId: ctx.user.id, action: `course.${status.toLowerCase()}`, entityType: "Course", entityId: courseId, countryId: c.countryId, ip: meta.ip, userAgent: meta.userAgent, before: { status: c.status } });
    return { ok: true };
  });
}
