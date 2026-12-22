import { z } from "zod";
import { prisma, withScope, type Tx } from "../../lib/db.ts";
import { audit } from "../../lib/audit.ts";
import { AppError, forbidden } from "../../lib/errors.ts";
import { can, type Permission } from "../../lib/rbac/permissions.ts";
import { restaurantWhere } from "../../lib/rbac/scope.ts";
import type { AuthContext, ClientMeta } from "../../lib/security/session.ts";
import { loadGrants } from "../../lib/security/session.ts";
import { assertNotFrozen } from "../platform/freeze.ts";
import { LANGS } from "../../lib/i18n/config.ts";
import { checkTransition, resolveContentLang, type ContentStatus, type Lang, type TStatus } from "../../lib/content/workflow.ts";
import { checkPracticalTransition, checkRoles, scorePractical, validateResults, type PStatus } from "../../lib/practical/practical.ts";
import { getEnv } from "../../lib/env.ts";

const id = z.string().min(8).max(64);
const lang = z.enum(LANGS);
const AREAS = ["GENERAL", "QUALITY", "SERVICE", "CLEANLINESS", "PROFIT", "PEOPLE", "PROMOTION"] as const;
const gate = (ctx: AuthContext) => { if (ctx.gate !== "ok") throw new AppError("session_incomplete", 403); };
const nf = () => new AppError("not_found", 404);
const allowMachine = () => getEnv().ALLOW_MACHINE_TRANSLATIONS === "true";
const need = (ctx: AuthContext, p: Permission, countryId: string | null) => { if (!can(ctx.grants, p, { countryId })) throw forbidden(); };
const visibleCountry = (ctx: AuthContext, c: string | null) => c === null || ctx.scope.isGlobal || ctx.scope.countryIds.includes(c);

async function notify(tx: Tx, userIds: string[], type: "APPROVAL_REQUIRED" | "SYSTEM", payload: object) {
  const ids = [...new Set(userIds)]; if (!ids.length) return;
  await tx.notification.createMany({ data: ids.map((userId) => ({ userId, type, payload })) });
}

// ═════════════ templates (authoring) ═════════════
const templateSchema = z.object({
  code: z.string().regex(/^[A-Z0-9-]{3,30}$/), area: z.enum(AREAS), positionId: id.nullable().default(null), sourceRef: z.string().max(200).optional(),
  countryId: id.nullable().default(null), passPct: z.number().int().min(1).max(100).default(80), evidenceRequired: z.boolean().default(true),
  translations: z.record(lang, z.object({ title: z.string().trim().min(2).max(200), instruction: z.string().trim().max(2000).optional() })),
  criteria: z.array(z.object({ maxScore: z.number().int().min(1).max(10).default(1), isCritical: z.boolean().default(false), texts: z.record(lang, z.string().trim().min(2).max(500)) })).min(1).max(40),
}).superRefine((t, c) => {
  if (!t.translations.en) c.addIssue({ code: "custom", message: "en_required" });
  t.criteria.forEach((k, i) => { if (!k.texts.en) c.addIssue({ code: "custom", message: `criterion_${i}_en_required` }); });
});

async function writeTemplate(tx: Tx, tid: string, i: z.infer<typeof templateSchema>) {
  await tx.practicalTemplateTranslation.deleteMany({ where: { templateId: tid } });
  await tx.practicalCriterion.deleteMany({ where: { templateId: tid } }); // DRAFT templates have no results yet
  for (const [l, t] of Object.entries(i.translations)) await tx.practicalTemplateTranslation.create({ data: { templateId: tid, lang: l as Lang, title: t!.title, instruction: t!.instruction ?? null } });
  for (const [n, k] of i.criteria.entries()) {
    const c = await tx.practicalCriterion.create({ data: { templateId: tid, sortOrder: n, maxScore: k.maxScore, isCritical: k.isCritical } });
    for (const [l, text] of Object.entries(k.texts)) await tx.practicalCriterionTranslation.create({ data: { criterionId: c.id, lang: l as Lang, text: text! } });
  }
}
export async function createTemplate(ctx: AuthContext, raw: unknown, meta: ClientMeta) {
  gate(ctx); const i = templateSchema.parse(raw);
  need(ctx, "quiz:manage", i.countryId); await assertNotFrozen(ctx, i.countryId);
  return prisma.$transaction(async (tx) => {
    const t = await tx.practicalTemplate.create({ data: { code: i.code, area: i.area, positionId: i.positionId, sourceRef: i.sourceRef, countryId: i.countryId, passPct: i.passPct, evidenceRequired: i.evidenceRequired, createdById: ctx.user.id } })
      .catch((e: { code?: string }) => { if (e?.code === "P2002") throw new AppError("slug_exists", 409); throw e; });
    await writeTemplate(tx, t.id, i);
    await audit(tx, { actorId: ctx.user.id, action: "practical.template.create", entityType: "PracticalTemplate", entityId: t.id, countryId: i.countryId, ip: meta.ip, userAgent: meta.userAgent });
    return { id: t.id };
  });
}
export async function updateTemplate(ctx: AuthContext, tid: string, raw: unknown, meta: ClientMeta) {
  gate(ctx); const i = templateSchema.parse(raw);
  return prisma.$transaction(async (tx) => {
    const t = await tx.practicalTemplate.findUnique({ where: { id: tid } });
    if (!t || !visibleCountry(ctx, t.countryId)) throw nf();
    need(ctx, "quiz:manage", t.countryId); await assertNotFrozen(ctx, t.countryId);
    if (t.status !== "DRAFT") throw new AppError("not_editable", 409);
    if (i.countryId !== t.countryId) throw new AppError("validation_error", 400);
    await tx.practicalTemplate.update({ where: { id: tid }, data: { area: i.area, positionId: i.positionId, sourceRef: i.sourceRef, passPct: i.passPct, evidenceRequired: i.evidenceRequired } });
    await writeTemplate(tx, tid, i);
    await audit(tx, { actorId: ctx.user.id, action: "practical.template.update", entityType: "PracticalTemplate", entityId: tid, countryId: t.countryId, ip: meta.ip, userAgent: meta.userAgent });
    return { ok: true };
  });
}
const TSTEP: Record<string, { to: ContentStatus; perm: Permission }> = {
  submit: { to: "IN_REVIEW", perm: "quiz:manage" }, approve: { to: "APPROVED", perm: "content:review" }, reject: { to: "DRAFT", perm: "content:review" },
  publish: { to: "PUBLISHED", perm: "content:publish" }, archive: { to: "ARCHIVED", perm: "content:publish" },
};
export async function transitionTemplate(ctx: AuthContext, tid: string, step: string, meta: ClientMeta) {
  gate(ctx); const s = TSTEP[step]; if (!s) throw new AppError("validation_error", 400);
  return prisma.$transaction(async (tx) => {
    const t = await tx.practicalTemplate.findUnique({ where: { id: tid } });
    if (!t || !visibleCountry(ctx, t.countryId)) throw nf();
    need(ctx, s.perm, t.countryId); await assertNotFrozen(ctx, t.countryId);
    checkTransition({ from: t.status as ContentStatus, to: s.to, actorId: ctx.user.id, authorId: t.createdById });
    await tx.practicalTemplate.update({ where: { id: tid }, data: { status: s.to } });
    await audit(tx, { actorId: ctx.user.id, action: `practical.template.${step}`, entityType: "PracticalTemplate", entityId: tid, countryId: t.countryId, ip: meta.ip, userAgent: meta.userAgent, before: { status: t.status }, after: { status: s.to } });
    return { status: s.to };
  });
}
export async function listTemplates(ctx: AuthContext, onlyPublished = false) {
  gate(ctx);
  const scope = ctx.scope.isGlobal ? {} : { OR: [{ countryId: null }, { countryId: { in: ctx.scope.countryIds } }] };
  const rows = await prisma.practicalTemplate.findMany({ where: { ...scope, ...(onlyPublished ? { status: "PUBLISHED" as const } : {}) }, orderBy: { code: "asc" }, include: { translations: true, _count: { select: { criteria: true } } } });
  return rows.map((r) => ({ id: r.id, code: r.code, area: r.area, status: r.status, countryId: r.countryId, criteria: r._count.criteria, passPct: r.passPct,
    title: r.translations.find((t) => t.lang === "en")?.title ?? r.translations[0]?.title ?? r.code }));
}
export async function getTemplateEditor(ctx: AuthContext, tid: string) {
  gate(ctx);
  const t = await prisma.practicalTemplate.findUnique({ where: { id: tid }, include: { translations: true, criteria: { orderBy: { sortOrder: "asc" }, include: { translations: true } } } });
  if (!t || !visibleCountry(ctx, t.countryId)) throw nf();
  need(ctx, "quiz:manage", t.countryId);
  return t;
}

// ═════════════ assessments ═════════════
async function employeeCtx(tx: Tx, employeeId: string) {
  const e = await tx.employment.findFirst({ where: { userId: employeeId, endedAt: null }, include: { restaurant: true } });
  if (!e) throw nf();
  return { restaurantId: e.restaurantId, countryId: e.countryId, regionId: e.restaurant.regionId };
}
const target = (e: { countryId: string; regionId: string; restaurantId: string }) => ({ countryId: e.countryId, regionId: e.regionId, restaurantId: e.restaurantId });

export async function assignPractical(ctx: AuthContext, raw: unknown, meta: ClientMeta) {
  gate(ctx); const i = z.object({ templateId: id, employeeId: id, trainerId: id.optional() }).parse(raw);
  return withScope(ctx.scope, async (tx) => {
    const emp = await employeeCtx(tx, i.employeeId);
    if (!can(ctx.grants, "practical:assess", target(emp))) throw nf();
    await assertNotFrozen(ctx, emp.countryId);
    const trainerId = i.trainerId ?? ctx.user.id;
    checkRoles({ employeeId: i.employeeId, trainerId });
    if (trainerId !== ctx.user.id && !can(await loadGrants(trainerId), "practical:assess", target(emp))) throw new AppError("hierarchy_violation", 403); // trainer must be allowed to assess here
    const tpl = await tx.practicalTemplate.findUnique({ where: { id: i.templateId } });
    if (!tpl || tpl.status !== "PUBLISHED" || !(tpl.countryId === null || tpl.countryId === emp.countryId)) throw nf();
    const prev = await tx.practicalAssessment.findMany({ where: { employeeId: i.employeeId, templateId: i.templateId }, select: { status: true, attemptNo: true } });
    if (prev.some((p) => p.status === "ASSIGNED" || p.status === "SUBMITTED")) throw new AppError("already_in_state", 409);
    if (prev.some((p) => p.status === "PASSED")) throw new AppError("already_in_state", 409);
    const a = await tx.practicalAssessment.create({ data: { templateId: i.templateId, employeeId: i.employeeId, trainerId, restaurantId: emp.restaurantId, countryId: emp.countryId, attemptNo: Math.max(0, ...prev.map((p) => p.attemptNo)) + 1 } })
      .catch((e: { code?: string }) => { if (e?.code === "P2002") throw new AppError("already_in_state", 409); throw e; });
    await audit(tx, { actorId: ctx.user.id, action: "practical.assign", entityType: "PracticalAssessment", entityId: a.id, countryId: emp.countryId, restaurantId: emp.restaurantId, ip: meta.ip, userAgent: meta.userAgent, after: { employeeId: i.employeeId, trainerId } });
    return { id: a.id };
  });
}

/** Who may see an assessment: the employee, the trainer, or a manager with practical permissions in that restaurant. */
function canView(ctx: AuthContext, a: { employeeId: string; trainerId: string; countryId: string; restaurantId: string }, regionId: string) {
  return a.employeeId === ctx.user.id || a.trainerId === ctx.user.id
    || can(ctx.grants, "practical:assess", { countryId: a.countryId, regionId, restaurantId: a.restaurantId }) || can(ctx.grants, "practical:approve", { countryId: a.countryId, regionId, restaurantId: a.restaurantId });
}

export async function getAssessment(ctx: AuthContext, aid: string) {
  gate(ctx); id.parse(aid);
  return withScope(ctx.scope, async (tx) => {
    const a = await tx.practicalAssessment.findUnique({ where: { id: aid }, include: { restaurant: { select: { regionId: true, code: true } }, employee: { select: { fullName: true } }, trainer: { select: { fullName: true } },
      template: { include: { translations: true, criteria: { orderBy: { sortOrder: "asc" }, include: { translations: true } } } }, criteria: true, evidence: true } });
    if (!a || !canView(ctx, a, a.restaurant.regionId)) throw nf();
    const L = ctx.user.preferredLang as Lang;
    const pickT = <T extends { lang: string }>(x: T[]) => x.find((t) => t.lang === L) ?? x.find((t) => t.lang === "en") ?? x[0];
    const res = new Map(a.criteria.map((r) => [r.criterionId, r]));
    const tr = pickT(a.template.translations);
    const reg = regionTarget(a, a.restaurant.regionId);
    return { id: a.id, status: a.status, attemptNo: a.attemptNo, scorePct: a.scorePct === null ? null : Number(a.scorePct), comment: a.comment, reviewComment: a.reviewComment, passPct: a.template.passPct, evidenceRequired: a.template.evidenceRequired,
      restaurant: a.restaurant.code, employee: a.employee.fullName, trainer: a.trainer.fullName, employeeId: a.employeeId, trainerId: a.trainerId, title: tr?.title ?? a.template.code, instruction: tr?.instruction ?? null,
      criteria: a.template.criteria.map((c) => ({ id: c.id, text: pickT(c.translations)?.text ?? "", maxScore: c.maxScore, isCritical: c.isCritical, score: res.get(c.id)?.score ?? null, passed: res.get(c.id)?.passed ?? null, note: res.get(c.id)?.note ?? null })),
      evidence: a.evidence.map((e) => e.mediaId),
      can: { evaluate: a.status === "ASSIGNED" && a.trainerId === ctx.user.id, decide: a.status === "SUBMITTED" && can(ctx.grants, "practical:approve", reg) && a.trainerId !== ctx.user.id && a.employeeId !== ctx.user.id,
             retrain: a.status === "FAILED" && can(ctx.grants, "practical:assess", reg) } };
  });
}
const regionTarget = (a: { countryId: string; restaurantId: string }, regionId: string) => ({ countryId: a.countryId, regionId, restaurantId: a.restaurantId });

const evalSchema = z.object({ results: z.array(z.object({ criterionId: id, score: z.number().int().min(0).max(10), note: z.string().max(500).optional() })).max(40), evidenceMediaIds: z.array(id).max(10).default([]), comment: z.string().trim().max(1000).optional() });
export async function evaluate(ctx: AuthContext, aid: string, raw: unknown, meta: ClientMeta) {
  gate(ctx); id.parse(aid); const i = evalSchema.parse(raw);
  return withScope(ctx.scope, async (tx) => {
    const a = await tx.practicalAssessment.findUnique({ where: { id: aid }, include: { template: { include: { criteria: true } }, restaurant: { select: { regionId: true } } } });
    if (!a || a.trainerId !== ctx.user.id) throw nf();
    const tgt = regionTarget(a, a.restaurant.regionId);
    if (!can(ctx.grants, "practical:assess", tgt)) throw forbidden(); // permission may have been revoked since assignment
    await assertNotFrozen(ctx, a.countryId);
    checkRoles({ employeeId: a.employeeId, trainerId: ctx.user.id });
    checkPracticalTransition(a.status as PStatus, "SUBMITTED");
    const results = validateResults(a.template.criteria, i.results);
    if (a.template.evidenceRequired && i.evidenceMediaIds.length === 0) throw new AppError("evidence_required", 400);
    if (i.evidenceMediaIds.length) {
      const media = await tx.mediaAsset.findMany({ where: { id: { in: i.evidenceMediaIds } } });
      // photo proof must be uploaded by the trainer and belong to this country (or be global)
      if (media.length !== new Set(i.evidenceMediaIds).size || media.some((m) => m.uploadedById !== ctx.user.id || m.kind !== "IMAGE" || (m.countryId !== null && m.countryId !== a.countryId))) throw new AppError("invalid_results", 400);
    }
    const sc = scorePractical(a.template.criteria, results, a.template.passPct);
    await tx.practicalCriterionResult.deleteMany({ where: { assessmentId: aid } }); // re-evaluation after "send back"
    await tx.practicalEvidence.deleteMany({ where: { assessmentId: aid } });
    for (const r of results) await tx.practicalCriterionResult.create({ data: { assessmentId: aid, criterionId: r.criterionId, score: r.score, passed: sc.perCriterion.find((p) => p.criterionId === r.criterionId)!.passed, note: r.note } });
    for (const m of i.evidenceMediaIds) await tx.practicalEvidence.create({ data: { assessmentId: aid, mediaId: m } });
    await tx.practicalAssessment.update({ where: { id: aid }, data: { status: "SUBMITTED", scorePct: sc.pct, comment: i.comment, submittedAt: new Date(), reviewComment: null } });
    // ask the restaurant's directors to confirm
    const dirs = await tx.roleAssignment.findMany({ where: { role: "RESTAURANT_DIRECTOR", restaurantId: a.restaurantId, revokedAt: null }, select: { userId: true } });
    await notify(tx, dirs.map((d) => d.userId).filter((u) => u !== ctx.user.id && u !== a.employeeId), "APPROVAL_REQUIRED", { kind: "practical", assessmentId: aid });
    await audit(tx, { actorId: ctx.user.id, action: "practical.evaluate", entityType: "PracticalAssessment", entityId: aid, countryId: a.countryId, restaurantId: a.restaurantId, ip: meta.ip, userAgent: meta.userAgent, after: { scorePct: sc.pct, criticalFailed: sc.criticalFailed } });
    return { scorePct: sc.pct };
  });
}

const decideSchema = z.object({ decision: z.enum(["APPROVE", "SEND_BACK"]), comment: z.string().trim().max(1000).optional() });
/** Manager confirmation. The manager confirms the trainer's result — the outcome (pass/fail) is computed, never typed in. */
export async function decide(ctx: AuthContext, aid: string, raw: unknown, meta: ClientMeta) {
  gate(ctx); id.parse(aid); const i = decideSchema.parse(raw);
  if (i.decision === "SEND_BACK" && (i.comment?.length ?? 0) < 5) throw new AppError("reason_required", 400);
  return withScope(ctx.scope, async (tx) => {
    const a = await tx.practicalAssessment.findUnique({ where: { id: aid }, include: { template: { include: { criteria: true } }, criteria: true, evidence: true, restaurant: { select: { regionId: true } } } });
    if (!a) throw nf();
    const tgt = regionTarget(a, a.restaurant.regionId);
    if (!can(ctx.grants, "practical:approve", tgt)) throw nf();
    await assertNotFrozen(ctx, a.countryId);
    checkRoles({ employeeId: a.employeeId, trainerId: a.trainerId, approverId: ctx.user.id });
    let to: PStatus = "ASSIGNED";
    if (i.decision === "APPROVE") {
      const sc = scorePractical(a.template.criteria, a.criteria.map((r) => ({ criterionId: r.criterionId, score: r.score })), a.template.passPct);
      to = sc.passed ? "PASSED" : "FAILED";
    }
    checkPracticalTransition(a.status as PStatus, to);
    await tx.practicalAssessment.update({ where: { id: aid }, data: i.decision === "APPROVE" ? { status: to, approvedById: ctx.user.id, approvedAt: new Date(), reviewComment: i.comment } : { status: "ASSIGNED", reviewComment: i.comment } });
    await notify(tx, [a.employeeId, a.trainerId], "SYSTEM", { kind: "practical-decision", assessmentId: aid, status: to });
    await audit(tx, { actorId: ctx.user.id, action: `practical.${i.decision === "APPROVE" ? "approve" : "send_back"}`, entityType: "PracticalAssessment", entityId: aid, countryId: a.countryId, restaurantId: a.restaurantId, ip: meta.ip, userAgent: meta.userAgent, after: { status: to } });
    return { status: to };
  });
}

/** Failed → retraining: closes this attempt as RETRAINING and opens attempt n+1 for the same trainer. */
export async function startRetraining(ctx: AuthContext, aid: string, meta: ClientMeta) {
  gate(ctx); id.parse(aid);
  return withScope(ctx.scope, async (tx) => {
    const a = await tx.practicalAssessment.findUnique({ where: { id: aid }, include: { restaurant: { select: { regionId: true } } } });
    if (!a) throw nf();
    if (!can(ctx.grants, "practical:assess", regionTarget(a, a.restaurant.regionId))) throw nf();
    await assertNotFrozen(ctx, a.countryId);
    checkPracticalTransition(a.status as PStatus, "RETRAINING");
    const emp = await tx.employment.findFirst({ where: { userId: a.employeeId, endedAt: null } });
    if (!emp) throw new AppError("no_active_employment", 409);
    await tx.practicalAssessment.update({ where: { id: aid }, data: { status: "RETRAINING" } });
    const n = await tx.practicalAssessment.create({ data: { templateId: a.templateId, employeeId: a.employeeId, trainerId: a.trainerId, restaurantId: emp.restaurantId, countryId: emp.countryId, attemptNo: a.attemptNo + 1 } });
    await notify(tx, [a.employeeId], "SYSTEM", { kind: "practical-retraining", assessmentId: n.id });
    await audit(tx, { actorId: ctx.user.id, action: "practical.retrain", entityType: "PracticalAssessment", entityId: aid, countryId: a.countryId, restaurantId: a.restaurantId, ip: meta.ip, userAgent: meta.userAgent, after: { next: n.id } });
    return { id: n.id };
  });
}

// ═════════════ lists ═════════════
/** What the signed-in person has to do / has done. */
export async function practicalBoard(ctx: AuthContext) {
  gate(ctx);
  return withScope(ctx.scope, async (tx) => {
    const L = ctx.user.preferredLang as Lang;
    const row = (a: { id: string; status: string; attemptNo: number; scorePct: unknown; template: { code: string; translations: { lang: string; title: string }[] }; employee?: { fullName: string } }) => ({
      id: a.id, status: a.status, attemptNo: a.attemptNo, scorePct: a.scorePct === null ? null : Number(a.scorePct), employee: a.employee?.fullName,
      title: (a.template.translations.find((t) => t.lang === L) ?? a.template.translations.find((t) => t.lang === "en") ?? a.template.translations[0])?.title ?? a.template.code });
    const inc = { template: { select: { code: true, translations: { select: { lang: true, title: true } } } }, employee: { select: { fullName: true } } };
    const mine = await tx.practicalAssessment.findMany({ where: { employeeId: ctx.user.id }, orderBy: { createdAt: "desc" }, include: inc, take: 50 });
    const toEvaluate = await tx.practicalAssessment.findMany({ where: { trainerId: ctx.user.id, status: "ASSIGNED" }, orderBy: { createdAt: "asc" }, include: inc, take: 100 });
    const rs = await tx.restaurant.findMany({ where: restaurantWhere(ctx.grants), select: { id: true, regionId: true, countryId: true } });
    const approvable = rs.filter((r) => can(ctx.grants, "practical:approve", { countryId: r.countryId, regionId: r.regionId, restaurantId: r.id })).map((r) => r.id);
    const toApprove = approvable.length ? await tx.practicalAssessment.findMany({ where: { restaurantId: { in: approvable }, status: "SUBMITTED", trainerId: { not: ctx.user.id }, employeeId: { not: ctx.user.id } }, orderBy: { submittedAt: "asc" }, include: inc, take: 100 }) : [];
    const failed = await tx.practicalAssessment.findMany({ where: { trainerId: ctx.user.id, status: "FAILED" }, include: inc, take: 50 });
    return { mine: mine.map(row), toEvaluate: toEvaluate.map(row), toApprove: toApprove.map(row), failed: failed.map(row) };
  });
}

/** Employees the caller may assess + published templates, for the "assign" form. */
export async function assignOptions(ctx: AuthContext) {
  gate(ctx);
  return withScope(ctx.scope, async (tx) => {
    const rs = await tx.restaurant.findMany({ where: { ...restaurantWhere(ctx.grants), archivedAt: null }, select: { id: true, regionId: true, countryId: true, code: true } });
    const ok = rs.filter((r) => can(ctx.grants, "practical:assess", { countryId: r.countryId, regionId: r.regionId, restaurantId: r.id }));
    if (!ok.length) return { employees: [], templates: [] };
    const emps = await tx.employment.findMany({ where: { endedAt: null, restaurantId: { in: ok.map((r) => r.id) }, userId: { not: ctx.user.id } }, include: { user: { select: { id: true, fullName: true } }, restaurant: { select: { code: true } } }, take: 500, orderBy: { user: { fullName: "asc" } } });
    const templates = await listTemplates(ctx, true);
    return { employees: emps.map((e) => ({ id: e.userId, label: `${e.user.fullName} · ${e.restaurant.code}` })), templates };
  });
}

/** "Practical skills" of one employee: latest result per template (theory results live in QuizAttempt, separately). */
export async function skillsOf(ctx: AuthContext, userId: string) {
  gate(ctx); id.parse(userId);
  return withScope(ctx.scope, async (tx) => {
    const rows = await tx.practicalAssessment.findMany({ where: { employeeId: userId, status: { in: ["PASSED", "FAILED", "RETRAINING"] } }, orderBy: { createdAt: "desc" }, include: { template: { select: { code: true, area: true } }, restaurant: { select: { regionId: true } } } });
    const visible = rows.filter((r) => canView(ctx, r, r.restaurant.regionId));
    const seen = new Set<string>();
    return visible.filter((r) => (seen.has(r.templateId) ? false : (seen.add(r.templateId), true))).map((r) => ({ template: r.template.code, area: r.template.area, status: r.status, scorePct: r.scorePct === null ? null : Number(r.scorePct), approvedAt: r.approvedAt }));
  });
}
