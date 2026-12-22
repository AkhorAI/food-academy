import { z } from "zod";
import { prisma, withScope, type Tx } from "../../lib/db.ts";
import { audit } from "../../lib/audit.ts";
import { AppError, forbidden } from "../../lib/errors.ts";
import { can, type Permission } from "../../lib/rbac/permissions.ts";
import { restaurantWhere } from "../../lib/rbac/scope.ts";
import type { AuthContext, ClientMeta } from "../../lib/security/session.ts";
import { assertNotFrozen } from "../platform/freeze.ts";
import { LANGS } from "../../lib/i18n/config.ts";
import { checkTransition, type ContentStatus, type Lang } from "../../lib/content/workflow.ts";
import { checkCorrectiveTransition, checkVerifier, dueAtFor, effectiveStatus, scoreInspection, validateInspection, type CStatus, type Sev } from "../../lib/inspection/inspection.ts";

const id = z.string().min(8).max(64);
const lang = z.enum(LANGS);
const TYPES = ["DAILY", "OPENING", "CLOSING", "KITCHEN_INSPECTION", "FOOD_SAFETY_INSPECTION", "QSC_AUDIT", "EQUIPMENT_INSPECTION"] as const;
const AREAS = ["GENERAL", "QUALITY", "SERVICE", "CLEANLINESS", "PROFIT", "PEOPLE", "PROMOTION"] as const;
const SEV = ["MINOR", "MAJOR", "CRITICAL"] as const;
const gate = (ctx: AuthContext) => { if (ctx.gate !== "ok") throw new AppError("session_incomplete", 403); };
const nf = () => new AppError("not_found", 404);
const need = (ctx: AuthContext, p: Permission, countryId: string | null) => { if (!can(ctx.grants, p, { countryId })) throw forbidden(); };
const visibleCountry = (ctx: AuthContext, c: string | null) => c === null || ctx.scope.isGlobal || ctx.scope.countryIds.includes(c);
const pickL = <T extends { lang: string }>(x: T[], L: string) => x.find((t) => t.lang === L) ?? x.find((t) => t.lang === "en") ?? x[0];

async function notify(tx: Tx, userIds: string[], payload: object) {
  const ids = [...new Set(userIds)]; if (!ids.length) return;
  await tx.notification.createMany({ data: ids.map((userId) => ({ userId, type: "AUDIT_FINDING" as const, payload })) });
}

// ═════════════ checklist templates (authoring, four-eyes) ═════════════
const templateSchema = z.object({
  code: z.string().regex(/^[A-Z0-9-]{3,30}$/), type: z.enum(TYPES), area: z.enum(AREAS), sourceRef: z.string().max(200).optional(),
  countryId: id.nullable().default(null), passPct: z.number().int().min(1).max(100).default(90), evidenceOnFail: z.boolean().default(true),
  translations: z.record(lang, z.object({ title: z.string().trim().min(2).max(200), instruction: z.string().trim().max(2000).optional() })),
  items: z.array(z.object({ maxScore: z.number().int().min(1).max(10).default(1), severityIfFail: z.enum(SEV).default("MINOR"), isMandatoryControl: z.boolean().default(false),
    texts: z.record(lang, z.string().trim().min(2).max(500)), guidance: z.record(lang, z.string().trim().max(1000)).default({}) })).min(1).max(100),
}).superRefine((t, c) => {
  if (!t.translations.en) c.addIssue({ code: "custom", message: "en_required" });
  t.items.forEach((k, i) => { if (!k.texts.en) c.addIssue({ code: "custom", message: `item_${i}_en_required` }); });
});
async function writeTemplate(tx: Tx, tid: string, i: z.infer<typeof templateSchema>) {
  await tx.checklistTemplateTranslation.deleteMany({ where: { templateId: tid } });
  await tx.checklistItem.deleteMany({ where: { templateId: tid } }); // only DRAFT templates are edited, so no inspection references them
  for (const [l, t] of Object.entries(i.translations)) await tx.checklistTemplateTranslation.create({ data: { templateId: tid, lang: l as Lang, title: t!.title, instruction: t!.instruction ?? null } });
  for (const [n, k] of i.items.entries()) {
    const it = await tx.checklistItem.create({ data: { templateId: tid, sortOrder: n, maxScore: k.maxScore, severityIfFail: k.severityIfFail, isMandatoryControl: k.isMandatoryControl } });
    for (const [l, text] of Object.entries(k.texts)) await tx.checklistItemTranslation.create({ data: { itemId: it.id, lang: l as Lang, text: text!, guidance: k.guidance[l as Lang] || null } });
  }
}
export async function createTemplate(ctx: AuthContext, raw: unknown, meta: ClientMeta) {
  gate(ctx); const i = templateSchema.parse(raw);
  need(ctx, "standard:write", i.countryId); await assertNotFrozen(ctx, i.countryId);
  return prisma.$transaction(async (tx) => {
    const t = await tx.checklistTemplate.create({ data: { code: i.code, type: i.type, area: i.area, sourceRef: i.sourceRef, countryId: i.countryId, passPct: i.passPct, evidenceOnFail: i.evidenceOnFail, createdById: ctx.user.id } })
      .catch((e: { code?: string }) => { if (e?.code === "P2002") throw new AppError("slug_exists", 409); throw e; });
    await writeTemplate(tx, t.id, i);
    await audit(tx, { actorId: ctx.user.id, action: "checklist.template.create", entityType: "ChecklistTemplate", entityId: t.id, countryId: i.countryId, ip: meta.ip, userAgent: meta.userAgent });
    return { id: t.id };
  });
}
export async function updateTemplate(ctx: AuthContext, tid: string, raw: unknown, meta: ClientMeta) {
  gate(ctx); const i = templateSchema.parse(raw);
  return prisma.$transaction(async (tx) => {
    const t = await tx.checklistTemplate.findUnique({ where: { id: tid } });
    if (!t || !visibleCountry(ctx, t.countryId)) throw nf();
    need(ctx, "standard:write", t.countryId); await assertNotFrozen(ctx, t.countryId);
    if (t.status !== "DRAFT") throw new AppError("not_editable", 409);
    if (i.countryId !== t.countryId) throw new AppError("validation_error", 400);
    await tx.checklistTemplate.update({ where: { id: tid }, data: { type: i.type, area: i.area, sourceRef: i.sourceRef, passPct: i.passPct, evidenceOnFail: i.evidenceOnFail } });
    await writeTemplate(tx, tid, i);
    await audit(tx, { actorId: ctx.user.id, action: "checklist.template.update", entityType: "ChecklistTemplate", entityId: tid, countryId: t.countryId, ip: meta.ip, userAgent: meta.userAgent });
    return { ok: true };
  });
}
const TSTEP: Record<string, { to: ContentStatus; perm: Permission }> = {
  submit: { to: "IN_REVIEW", perm: "standard:write" }, approve: { to: "APPROVED", perm: "standard:approve" }, reject: { to: "DRAFT", perm: "standard:approve" },
  publish: { to: "PUBLISHED", perm: "standard:approve" }, archive: { to: "ARCHIVED", perm: "standard:approve" },
};
export async function transitionTemplate(ctx: AuthContext, tid: string, step: string, meta: ClientMeta) {
  gate(ctx); const s = TSTEP[step]; if (!s) throw new AppError("validation_error", 400);
  return prisma.$transaction(async (tx) => {
    const t = await tx.checklistTemplate.findUnique({ where: { id: tid } });
    if (!t || !visibleCountry(ctx, t.countryId)) throw nf();
    need(ctx, s.perm, t.countryId); await assertNotFrozen(ctx, t.countryId);
    checkTransition({ from: t.status as ContentStatus, to: s.to, actorId: ctx.user.id, authorId: t.createdById });
    await tx.checklistTemplate.update({ where: { id: tid }, data: { status: s.to } });
    await audit(tx, { actorId: ctx.user.id, action: `checklist.template.${step}`, entityType: "ChecklistTemplate", entityId: tid, countryId: t.countryId, ip: meta.ip, userAgent: meta.userAgent, before: { status: t.status }, after: { status: s.to } });
    return { status: s.to };
  });
}
export async function listTemplates(ctx: AuthContext, onlyPublished = false) {
  gate(ctx);
  if (!onlyPublished && !ctx.grants.some((g) => ["OWNER", "COUNTRY_CEO", "CONTENT_AUTHOR", "CONTENT_REVIEWER", "QUALITY_MANAGER"].includes(g.role))) throw forbidden();
  const scope = ctx.scope.isGlobal ? {} : { OR: [{ countryId: null }, { countryId: { in: ctx.scope.countryIds } }] };
  const rows = await prisma.checklistTemplate.findMany({ where: { ...scope, ...(onlyPublished ? { status: "PUBLISHED" as const } : {}) }, orderBy: { code: "asc" }, include: { translations: true, _count: { select: { items: true } } } });
  return rows.map((r) => ({ id: r.id, code: r.code, type: r.type, area: r.area, status: r.status, countryId: r.countryId, items: r._count.items, passPct: r.passPct, title: pickL(r.translations, ctx.user.preferredLang)?.title ?? r.code }));
}
export async function getTemplateEditor(ctx: AuthContext, tid: string) {
  gate(ctx); id.parse(tid);
  const t = await prisma.checklistTemplate.findUnique({ where: { id: tid }, include: { translations: true, items: { orderBy: { sortOrder: "asc" }, include: { translations: true } } } });
  if (!t || !visibleCountry(ctx, t.countryId)) throw nf();
  if (!(can(ctx.grants, "standard:write", { countryId: t.countryId }) || can(ctx.grants, "standard:approve", { countryId: t.countryId }))) throw forbidden();
  return t;
}

// ═════════════ inspections ═════════════
type RTarget = { countryId: string; regionId: string; restaurantId: string };
async function restaurantTarget(tx: Tx, restaurantId: string): Promise<RTarget> {
  const r = await tx.restaurant.findUnique({ where: { id: restaurantId } });
  if (!r || r.archivedAt) throw nf();
  return { countryId: r.countryId, regionId: r.regionId, restaurantId: r.id };
}
const canSee = (ctx: AuthContext, x: { inspectorId?: string; assigneeId?: string | null }, t: RTarget) =>
  x.inspectorId === ctx.user.id || x.assigneeId === ctx.user.id || can(ctx.grants, "inspection:read", t) || can(ctx.grants, "corrective:manage", t);

/** Restaurants the caller may inspect + published checklists that apply there. */
export async function inspectOptions(ctx: AuthContext) {
  gate(ctx);
  return withScope(ctx.scope, async (tx) => {
    const rs = await tx.restaurant.findMany({ where: { ...restaurantWhere(ctx.grants), archivedAt: null }, select: { id: true, code: true, name: true, regionId: true, countryId: true }, orderBy: { code: "asc" } });
    const ok = rs.filter((r) => can(ctx.grants, "inspection:perform", { countryId: r.countryId, regionId: r.regionId, restaurantId: r.id }));
    return { restaurants: ok.map((r) => ({ id: r.id, label: `${r.code} · ${r.name}`, countryId: r.countryId })), templates: ok.length ? await listTemplates(ctx, true) : [] };
  });
}

export async function startInspection(ctx: AuthContext, raw: unknown, meta: ClientMeta) {
  gate(ctx); const i = z.object({ templateId: id, restaurantId: id }).parse(raw);
  return withScope(ctx.scope, async (tx) => {
    const tg = await restaurantTarget(tx, i.restaurantId);
    if (!can(ctx.grants, "inspection:perform", tg)) throw nf();
    await assertNotFrozen(ctx, tg.countryId);
    const tpl = await tx.checklistTemplate.findUnique({ where: { id: i.templateId } });
    if (!tpl || tpl.status !== "PUBLISHED" || !(tpl.countryId === null || tpl.countryId === tg.countryId)) throw nf();
    const open = await tx.inspection.findFirst({ where: { templateId: i.templateId, restaurantId: i.restaurantId, inspectorId: ctx.user.id, status: "IN_PROGRESS" } });
    if (open) return { id: open.id };
    const ins = await tx.inspection.create({ data: { templateId: i.templateId, restaurantId: i.restaurantId, countryId: tg.countryId, inspectorId: ctx.user.id } });
    await audit(tx, { actorId: ctx.user.id, action: "inspection.start", entityType: "Inspection", entityId: ins.id, countryId: tg.countryId, restaurantId: i.restaurantId, ip: meta.ip, userAgent: meta.userAgent });
    return { id: ins.id };
  });
}

export async function getInspection(ctx: AuthContext, iid: string) {
  gate(ctx); id.parse(iid);
  return withScope(ctx.scope, async (tx) => {
    const x = await tx.inspection.findUnique({ where: { id: iid }, include: { restaurant: { select: { code: true, name: true, regionId: true } }, inspector: { select: { fullName: true } },
      template: { include: { translations: true, items: { orderBy: { sortOrder: "asc" }, include: { translations: true } } } }, results: { include: { corrective: true } } } });
    if (!x) throw nf();
    const tg = { countryId: x.countryId, regionId: x.restaurant.regionId, restaurantId: x.restaurantId };
    if (!canSee(ctx, x, tg)) throw nf();
    const L = ctx.user.preferredLang; const res = new Map(x.results.map((r) => [r.itemId, r]));
    const now = new Date();
    return { id: x.id, status: x.status, scorePct: x.scorePct === null ? null : Number(x.scorePct), passed: x.passed, startedAt: x.startedAt, completedAt: x.completedAt,
      restaurantId: x.restaurantId, restaurant: `${x.restaurant.code} · ${x.restaurant.name}`, inspector: x.inspector.fullName, title: pickL(x.template.translations, L)?.title ?? x.template.code, instruction: pickL(x.template.translations, L)?.instruction ?? null,
      passPct: x.template.passPct, evidenceOnFail: x.template.evidenceOnFail, countryId: x.countryId,
      items: x.template.items.map((it) => { const r = res.get(it.id); const tr = pickL(it.translations, L);
        return { id: it.id, text: tr?.text ?? "", guidance: tr?.guidance ?? null, maxScore: it.maxScore, severity: it.severityIfFail, mandatory: it.isMandatoryControl,
          result: r?.result ?? null, note: r?.note ?? null, corrective: r?.corrective ? { id: r.corrective.id, status: effectiveStatus(r.corrective.status as CStatus, r.corrective.dueAt, now), dueAt: r.corrective.dueAt } : null }; }),
      can: { complete: x.status === "IN_PROGRESS" && x.inspectorId === ctx.user.id, cancel: x.status === "IN_PROGRESS" && x.inspectorId === ctx.user.id } };
  });
}

const completeSchema = z.object({
  results: z.array(z.object({ itemId: id, result: z.enum(["PASS", "FAIL", "NOT_APPLICABLE"]), note: z.string().max(500).optional(), responsibleId: id.nullable().optional(), evidenceMediaIds: z.array(id).max(5).default([]) })).max(100),
});
/** Finish an inspection: score it on the server, and open a Corrective Action for every failed item. */
export async function completeInspection(ctx: AuthContext, iid: string, raw: unknown, meta: ClientMeta) {
  gate(ctx); id.parse(iid); const i = completeSchema.parse(raw);
  return withScope(ctx.scope, async (tx) => {
    const x = await tx.inspection.findUnique({ where: { id: iid }, include: { template: { include: { items: { include: { translations: true } } } }, restaurant: { select: { regionId: true } } } });
    if (!x || x.inspectorId !== ctx.user.id) throw nf();
    const tg = { countryId: x.countryId, regionId: x.restaurant.regionId, restaurantId: x.restaurantId };
    if (!can(ctx.grants, "inspection:perform", tg)) throw forbidden();
    await assertNotFrozen(ctx, x.countryId);
    if (x.status !== "IN_PROGRESS") throw new AppError("bad_transition", 409);
    const items = x.template.items.map((t) => ({ id: t.id, maxScore: t.maxScore, severityIfFail: t.severityIfFail as Sev, isMandatoryControl: t.isMandatoryControl }));
    const results = validateInspection(items, i.results);
    const evBy = new Map(i.results.map((r) => [r.itemId, r.evidenceMediaIds]));
    const allMedia = [...new Set(i.results.flatMap((r) => r.evidenceMediaIds))];
    if (x.template.evidenceOnFail && results.some((r) => r.result === "FAIL" && !(evBy.get(r.itemId)?.length))) throw new AppError("evidence_required", 400);
    if (allMedia.length) {
      const media = await tx.mediaAsset.findMany({ where: { id: { in: allMedia } } });
      if (media.length !== allMedia.length || media.some((m) => m.uploadedById !== ctx.user.id || m.kind !== "IMAGE" || (m.countryId !== null && m.countryId !== x.countryId))) throw nf();
    }
    // a responsible person must work in this restaurant
    const resp = [...new Set(i.results.map((r) => r.responsibleId).filter((v): v is string => !!v))];
    if (resp.length) { const ok = await tx.employment.findMany({ where: { userId: { in: resp }, restaurantId: x.restaurantId, endedAt: null }, select: { userId: true } }); if (ok.length !== resp.length) throw new AppError("validation_error", 400); }
    const sc = scoreInspection(items, results, x.template.passPct);
    const now = new Date(); const L = "en";
    let created = 0;
    for (const r of results) {
      const row = await tx.inspectionItemResult.create({ data: { inspectionId: iid, itemId: r.itemId, result: r.result, score: r.result === "PASS" ? items.find((t) => t.id === r.itemId)!.maxScore : 0, note: r.note, responsibleId: i.results.find((q) => q.itemId === r.itemId)?.responsibleId ?? null } });
      for (const m of evBy.get(r.itemId) ?? []) await tx.inspectionEvidence.create({ data: { resultId: row.id, mediaId: m } });
      if (r.result === "FAIL") {
        const it = x.template.items.find((t) => t.id === r.itemId)!; const sev = it.severityIfFail as Sev;
        await tx.correctiveAction.create({ data: { resultId: row.id, restaurantId: x.restaurantId, countryId: x.countryId, severity: sev, description: `${it.translations.find((t) => t.lang === L)?.text ?? ""} — ${r.note}`.slice(0, 1000), assigneeId: row.responsibleId, dueAt: dueAtFor(sev, now) } });
        created++;
      }
    }
    await tx.inspection.update({ where: { id: iid }, data: { status: "COMPLETED", scorePct: sc.pct, passed: sc.passed, completedAt: now } });
    const dirs = await tx.roleAssignment.findMany({ where: { restaurantId: x.restaurantId, revokedAt: null, role: { in: ["RESTAURANT_DIRECTOR"] } }, select: { userId: true } });
    const assignees = i.results.map((r) => r.responsibleId).filter((v): v is string => !!v);
    if (created) await notify(tx, [...dirs.map((d) => d.userId), ...assignees].filter((u) => u !== ctx.user.id), { kind: "inspection", inspectionId: iid, findings: created, passed: sc.passed });
    await audit(tx, { actorId: ctx.user.id, action: "inspection.complete", entityType: "Inspection", entityId: iid, countryId: x.countryId, restaurantId: x.restaurantId, ip: meta.ip, userAgent: meta.userAgent, after: { scorePct: sc.pct, passed: sc.passed, findings: created } });
    return { scorePct: sc.pct, passed: sc.passed, findings: created };
  });
}
export async function cancelInspection(ctx: AuthContext, iid: string, meta: ClientMeta) {
  gate(ctx); id.parse(iid);
  return withScope(ctx.scope, async (tx) => {
    const x = await tx.inspection.findUnique({ where: { id: iid } });
    if (!x || x.inspectorId !== ctx.user.id) throw nf();
    if (x.status !== "IN_PROGRESS") throw new AppError("bad_transition", 409);
    await tx.inspection.update({ where: { id: iid }, data: { status: "CANCELLED", completedAt: new Date() } });
    await audit(tx, { actorId: ctx.user.id, action: "inspection.cancel", entityType: "Inspection", entityId: iid, countryId: x.countryId, restaurantId: x.restaurantId, ip: meta.ip, userAgent: meta.userAgent });
    return { ok: true };
  });
}

export async function listInspections(ctx: AuthContext) {
  gate(ctx);
  return withScope(ctx.scope, async (tx) => {
    const rs = await tx.restaurant.findMany({ where: restaurantWhere(ctx.grants), select: { id: true, regionId: true, countryId: true } });
    const readable = rs.filter((r) => can(ctx.grants, "inspection:read", { countryId: r.countryId, regionId: r.regionId, restaurantId: r.id })).map((r) => r.id);
    const rows = await tx.inspection.findMany({ where: { OR: [{ inspectorId: ctx.user.id }, ...(readable.length ? [{ restaurantId: { in: readable } }] : [])] }, orderBy: { startedAt: "desc" }, take: 100,
      include: { restaurant: { select: { code: true } }, inspector: { select: { fullName: true } }, template: { select: { code: true, translations: true } } } });
    return rows.map((x) => ({ id: x.id, status: x.status, scorePct: x.scorePct === null ? null : Number(x.scorePct), passed: x.passed, startedAt: x.startedAt, restaurant: x.restaurant.code, inspector: x.inspector.fullName, title: pickL(x.template.translations, ctx.user.preferredLang)?.title ?? x.template.code }));
  });
}

// ═════════════ corrective actions ═════════════
export async function listCorrective(ctx: AuthContext, raw: unknown) {
  gate(ctx); const f = z.object({ status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED", "VERIFIED", "OVERDUE"]).optional(), mine: z.coerce.boolean().optional() }).parse(raw ?? {});
  return withScope(ctx.scope, async (tx) => {
    const rs = await tx.restaurant.findMany({ where: restaurantWhere(ctx.grants), select: { id: true, regionId: true, countryId: true } });
    const seen = rs.filter((r) => can(ctx.grants, "corrective:manage", { countryId: r.countryId, regionId: r.regionId, restaurantId: r.id }) || can(ctx.grants, "inspection:read", { countryId: r.countryId, regionId: r.regionId, restaurantId: r.id })).map((r) => r.id);
    const rows = await tx.correctiveAction.findMany({ where: { OR: [{ assigneeId: ctx.user.id }, ...(seen.length && !f.mine ? [{ restaurantId: { in: seen } }] : [])] }, orderBy: [{ dueAt: "asc" }], take: 200,
      include: { assignee: { select: { fullName: true } }, result: { select: { inspectionId: true } } } });
    const regionOf = new Map(rs.map((r) => [r.id, r]));
    const now = new Date();
    const out = rows.map((c) => { const st = effectiveStatus(c.status as CStatus, c.dueAt, now); const r = regionOf.get(c.restaurantId);
      const mgr = !!r && can(ctx.grants, "corrective:manage", { countryId: c.countryId, regionId: r.regionId, restaurantId: c.restaurantId });
      return { id: c.id, restaurantId: c.restaurantId, severity: c.severity, description: c.description, status: st, dueAt: c.dueAt, assignee: c.assignee?.fullName ?? null, assigneeId: c.assigneeId, inspectionId: c.result.inspectionId, resolutionNote: c.resolutionNote, reopenReason: c.reopenReason,
        can: { assign: mgr && st !== "VERIFIED", start: (mgr || c.assigneeId === ctx.user.id) && (st === "OPEN" || st === "OVERDUE"), resolve: (mgr || c.assigneeId === ctx.user.id) && c.status === "IN_PROGRESS",
               verify: mgr && c.status === "RESOLVED" && c.resolvedById !== ctx.user.id && c.assigneeId !== ctx.user.id, reopen: mgr && c.status === "RESOLVED" } }; });
    return f.status ? out.filter((c) => c.status === f.status) : out;
  });
}

const actSchema = z.object({ assigneeId: id.optional(), note: z.string().trim().max(1000).optional() });
/** assign | start | resolve | verify | reopen */
export async function correctiveAction(ctx: AuthContext, cid: string, action: string, raw: unknown, meta: ClientMeta) {
  gate(ctx); id.parse(cid); const i = actSchema.parse(raw ?? {});
  return withScope(ctx.scope, async (tx) => {
    const c = await tx.correctiveAction.findUnique({ where: { id: cid }, include: { result: { include: { inspection: { select: { restaurant: { select: { regionId: true } } } } } } } });
    if (!c) throw nf();
    const tg = { countryId: c.countryId, regionId: c.result.inspection.restaurant.regionId, restaurantId: c.restaurantId };
    const mgr = can(ctx.grants, "corrective:manage", tg); const isAssignee = c.assigneeId === ctx.user.id;
    if (!mgr && !isAssignee) throw nf();
    await assertNotFrozen(ctx, c.countryId);
    const now = new Date(); const cur = c.status as CStatus;
    const done = async (data: object, extra: object = {}) => { await tx.correctiveAction.update({ where: { id: cid }, data });
      await audit(tx, { actorId: ctx.user.id, action: `corrective.${action}`, entityType: "CorrectiveAction", entityId: cid, countryId: c.countryId, restaurantId: c.restaurantId, ip: meta.ip, userAgent: meta.userAgent, before: { status: c.status }, after: extra }); return { ok: true }; };
    switch (action) {
      case "assign": {
        if (!mgr) throw forbidden(); if (!i.assigneeId || cur === "VERIFIED") throw new AppError("validation_error", 400);
        const e = await tx.employment.findFirst({ where: { userId: i.assigneeId, restaurantId: c.restaurantId, endedAt: null } }); if (!e) throw new AppError("validation_error", 400);
        await notify(tx, [i.assigneeId], { kind: "corrective", correctiveId: cid });
        return done({ assigneeId: i.assigneeId }, { assigneeId: i.assigneeId });
      }
      case "start": checkCorrectiveTransition(cur, "IN_PROGRESS"); return done({ status: "IN_PROGRESS" }, { status: "IN_PROGRESS" });
      case "resolve":
        checkCorrectiveTransition(cur, "RESOLVED"); if ((i.note?.length ?? 0) < 5) throw new AppError("reason_required", 400);
        await notify(tx, (await tx.roleAssignment.findMany({ where: { restaurantId: c.restaurantId, revokedAt: null, role: "RESTAURANT_DIRECTOR" }, select: { userId: true } })).map((d) => d.userId).filter((u) => u !== ctx.user.id), { kind: "corrective-resolved", correctiveId: cid });
        return done({ status: "RESOLVED", resolvedAt: now, resolvedById: ctx.user.id, resolutionNote: i.note }, { status: "RESOLVED" });
      case "verify":
        if (!mgr) throw forbidden(); checkCorrectiveTransition(cur, "VERIFIED"); checkVerifier({ verifierId: ctx.user.id, resolverId: c.resolvedById, assigneeId: c.assigneeId });
        return done({ status: "VERIFIED", verifiedById: ctx.user.id, verifiedAt: now }, { status: "VERIFIED" });
      case "reopen":
        if (!mgr) throw forbidden(); checkCorrectiveTransition(cur, "IN_PROGRESS"); if ((i.note?.length ?? 0) < 5) throw new AppError("reason_required", 400);
        if (c.assigneeId) await notify(tx, [c.assigneeId], { kind: "corrective-reopened", correctiveId: cid });
        return done({ status: "IN_PROGRESS", resolvedAt: null, reopenReason: i.note }, { status: "IN_PROGRESS" });
      default: throw nf();
    }
  });
}

/** People who can be made responsible in a restaurant (for the assign / responsible pickers). */
export async function restaurantPeople(ctx: AuthContext, restaurantId: string) {
  gate(ctx); id.parse(restaurantId);
  return withScope(ctx.scope, async (tx) => {
    const tg = await restaurantTarget(tx, restaurantId);
    if (!(can(ctx.grants, "inspection:perform", tg) || can(ctx.grants, "corrective:manage", tg))) throw nf();
    const e = await tx.employment.findMany({ where: { restaurantId, endedAt: null }, include: { user: { select: { id: true, fullName: true } } }, orderBy: { user: { fullName: "asc" } }, take: 300 });
    return e.map((x) => ({ id: x.userId, label: x.user.fullName }));
  });
}
