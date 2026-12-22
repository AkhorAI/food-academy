import { z } from "zod";
import { prisma, withScope, type Tx } from "../../lib/db.ts";
import { audit } from "../../lib/audit.ts";
import { AppError, forbidden } from "../../lib/errors.ts";
import { can, type Permission } from "../../lib/rbac/permissions.ts";
import { restaurantWhere } from "../../lib/rbac/scope.ts";
import { getEnv } from "../../lib/env.ts";
import type { AuthContext, ClientMeta } from "../../lib/security/session.ts";
import { assertNotFrozen } from "../platform/freeze.ts";
import { LANGS } from "../../lib/i18n/config.ts";
import { validateBlocks, translationCoverage, type Block } from "../../lib/content/blocks.ts";
import { checkTransition, isEditable, resolveContentLang, type ContentStatus, type Lang, type TStatus } from "../../lib/content/workflow.ts";
import { ackStats, currentVersion, supersede, upcomingVersion } from "../../lib/standards/standards.ts";

const id = z.string().min(8).max(64);
const lang = z.enum(LANGS);
const TYPES = ["SOP", "QSC", "FOOD_SAFETY", "CLEANING", "PRODUCT_PREPARATION", "SERVICE", "EQUIPMENT"] as const;
const AREAS = ["GENERAL", "QUALITY", "SERVICE", "CLEANLINESS", "PROFIT", "PEOPLE", "PROMOTION"] as const;
const gate = (ctx: AuthContext) => { if (ctx.gate !== "ok") throw new AppError("session_incomplete", 403); };
const nf = () => new AppError("not_found", 404);
const allowMachine = () => getEnv().ALLOW_MACHINE_TRANSLATIONS === "true";
const need = (ctx: AuthContext, p: Permission, countryId: string | null) => { if (!can(ctx.grants, p, { countryId })) throw forbidden(); };
const visibleCountry = (ctx: AuthContext, c: string | null) => c === null || ctx.scope.isGlobal || ctx.scope.countryIds.includes(c);

// ═════════════ authoring ═════════════
const createSchema = z.object({ code: z.string().regex(/^[A-Z0-9-]{3,40}$/), type: z.enum(TYPES), area: z.enum(AREAS).default("GENERAL"), countryId: id.nullable().default(null), sourceRef: z.string().max(200).optional(), title: z.string().trim().min(2).max(200) });
export async function createStandard(ctx: AuthContext, raw: unknown, meta: ClientMeta) {
  gate(ctx); const i = createSchema.parse(raw);
  need(ctx, "standard:write", i.countryId); await assertNotFrozen(ctx, i.countryId);
  return prisma.$transaction(async (tx) => {
    const s = await tx.standard.create({ data: { code: i.code, type: i.type, area: i.area, countryId: i.countryId, sourceRef: i.sourceRef } })
      .catch((e: { code?: string }) => { if (e?.code === "P2002") throw new AppError("slug_exists", 409); throw e; });
    const v = await tx.standardVersion.create({ data: { standardId: s.id, versionNo: 1, responsibleId: ctx.user.id, authorId: ctx.user.id, translations: { create: { lang: "en", title: i.title, body: [] } } } });
    await audit(tx, { actorId: ctx.user.id, action: "standard.create", entityType: "Standard", entityId: s.id, countryId: i.countryId, ip: meta.ip, userAgent: meta.userAgent, after: { code: i.code } });
    return { standardId: s.id, versionId: v.id };
  });
}

async function chain(tx: Tx, ctx: AuthContext, versionId: string) {
  const v = await tx.standardVersion.findUnique({ where: { id: versionId }, include: { translations: true, standard: true } });
  if (!v || !visibleCountry(ctx, v.standard.countryId)) throw nf();
  return v;
}

export async function listStandardsAdmin(ctx: AuthContext) {
  gate(ctx);
  if (!ctx.grants.some((g) => ["OWNER", "COUNTRY_CEO", "CONTENT_AUTHOR", "CONTENT_REVIEWER", "QUALITY_MANAGER"].includes(g.role))) throw forbidden();
  const scope = ctx.scope.isGlobal ? {} : { OR: [{ countryId: null }, { countryId: { in: ctx.scope.countryIds } }] };
  const rows = await prisma.standard.findMany({ where: { ...scope, archivedAt: null }, orderBy: { code: "asc" }, include: { versions: { orderBy: { versionNo: "desc" }, take: 1, include: { translations: { select: { lang: true, title: true } } } } } });
  return rows.map((s) => ({ id: s.id, code: s.code, type: s.type, area: s.area, countryId: s.countryId, latest: s.versions[0] ? { id: s.versions[0].id, no: s.versions[0].versionNo, status: s.versions[0].status, title: s.versions[0].translations.find((t) => t.lang === "en")?.title ?? s.code } : null }));
}

/** Same DTO shape as the lesson editor, so the same editor component serves both. */
export async function getStandardEditor(ctx: AuthContext, standardId: string, versionId?: string) {
  gate(ctx); id.parse(standardId);
  return prisma.$transaction(async (tx) => {
    const s = await tx.standard.findUnique({ where: { id: standardId } });
    if (!s || !visibleCountry(ctx, s.countryId)) throw nf();
    if (!(can(ctx.grants, "standard:write", { countryId: s.countryId }) || can(ctx.grants, "standard:approve", { countryId: s.countryId }))) throw forbidden();
    const versions = await tx.standardVersion.findMany({ where: { standardId }, orderBy: { versionNo: "desc" }, select: { id: true, versionNo: true, status: true, effectiveFrom: true, effectiveTo: true, authorId: true, changeNote: true } });
    const cur = versions.find((v) => v.id === versionId) ?? versions[0]; if (!cur) throw nf();
    const translations = await tx.standardVersionTranslation.findMany({ where: { standardVersionId: cur.id } });
    const approvals = await tx.standardApproval.findMany({ where: { standardVersionId: cur.id }, orderBy: { decidedAt: "asc" }, include: { approver: { select: { fullName: true } } } });
    const src = translations.find((t) => t.lang === "en");
    const lastReject = [...approvals].reverse().find((a) => a.decision === "REJECTED");
    return { standard: s, versions, version: cur, translations: translations.map((t) => ({ lang: t.lang, title: t.title, blocks: t.body as unknown as Block[], status: t.status })),
      coverage: Object.fromEntries(translations.map((t) => [t.lang, translationCoverage((src?.body as unknown as Block[]) ?? [], (t.body as unknown as Block[]) ?? [])])),
      history: approvals.map((a) => ({ decision: a.decision, by: a.approver.fullName, at: a.decidedAt, comment: a.comment })),
      reviewNote: cur.status === "DRAFT" ? lastReject?.comment ?? null : null,
      canEdit: isEditable(cur.status as ContentStatus) && can(ctx.grants, "standard:write", { countryId: s.countryId }) };
  });
}

export async function saveStandardTranslation(ctx: AuthContext, versionId: string, raw: unknown, meta: ClientMeta) {
  gate(ctx); const i = z.object({ lang, title: z.string().trim().min(1).max(200), blocks: z.array(z.unknown()).max(400) }).parse(raw);
  const blocks = validateBlocks(i.blocks, { allowEmpty: true });
  return prisma.$transaction(async (tx) => {
    const v = await chain(tx, ctx, versionId);
    need(ctx, "standard:write", v.standard.countryId); await assertNotFrozen(ctx, v.standard.countryId);
    if (!isEditable(v.status as ContentStatus)) throw new AppError("not_editable", 409);
    await tx.standardVersionTranslation.upsert({ where: { standardVersionId_lang: { standardVersionId: versionId, lang: i.lang } },
      create: { standardVersionId: versionId, lang: i.lang, title: i.title, body: blocks as object[], status: "DRAFT" }, update: { title: i.title, body: blocks as object[], status: "DRAFT" } });
    await audit(tx, { actorId: ctx.user.id, action: "standard.translation.save", entityType: "StandardVersion", entityId: versionId, countryId: v.standard.countryId, ip: meta.ip, userAgent: meta.userAgent, after: { lang: i.lang, blocks: blocks.length } });
    return { ok: true };
  });
}

const metaSchema = z.object({ effectiveFrom: z.string().refine((s) => !Number.isNaN(Date.parse(s))).transform((s) => new Date(s)), changeNote: z.string().trim().max(500).optional() });
export async function setStandardMeta(ctx: AuthContext, versionId: string, raw: unknown, meta: ClientMeta) {
  gate(ctx); const i = metaSchema.parse(raw);
  return prisma.$transaction(async (tx) => {
    const v = await chain(tx, ctx, versionId);
    need(ctx, "standard:write", v.standard.countryId); await assertNotFrozen(ctx, v.standard.countryId);
    if (v.status !== "DRAFT" && v.status !== "APPROVED") throw new AppError("not_editable", 409);
    await tx.standardVersion.update({ where: { id: versionId }, data: { effectiveFrom: i.effectiveFrom, changeNote: i.changeNote } });
    await audit(tx, { actorId: ctx.user.id, action: "standard.meta", entityType: "StandardVersion", entityId: versionId, countryId: v.standard.countryId, ip: meta.ip, userAgent: meta.userAgent, after: { effectiveFrom: i.effectiveFrom } });
    return { ok: true };
  });
}

export async function startNewStandardVersion(ctx: AuthContext, standardId: string, meta: ClientMeta) {
  gate(ctx); id.parse(standardId);
  return prisma.$transaction(async (tx) => {
    const s = await tx.standard.findUnique({ where: { id: standardId } });
    if (!s || !visibleCountry(ctx, s.countryId)) throw nf();
    need(ctx, "standard:write", s.countryId); await assertNotFrozen(ctx, s.countryId);
    const last = await tx.standardVersion.findFirst({ where: { standardId }, orderBy: { versionNo: "desc" }, include: { translations: true } });
    if (!last || ["DRAFT", "IN_REVIEW", "APPROVED"].includes(last.status)) throw new AppError("bad_transition", 409);
    const v = await tx.standardVersion.create({ data: { standardId, versionNo: last.versionNo + 1, responsibleId: ctx.user.id, authorId: ctx.user.id,
      translations: { create: last.translations.map((t) => ({ lang: t.lang, title: t.title, body: t.body as object[], status: "DRAFT" as TStatus })) } } });
    await audit(tx, { actorId: ctx.user.id, action: "standard.version.create", entityType: "StandardVersion", entityId: v.id, countryId: s.countryId, ip: meta.ip, userAgent: meta.userAgent });
    return { versionId: v.id };
  });
}

const STEP: Record<string, { to: ContentStatus; perm: Permission; decision: string }> = {
  submit: { to: "IN_REVIEW", perm: "standard:write", decision: "SUBMITTED" }, approve: { to: "APPROVED", perm: "standard:approve", decision: "APPROVED" },
  reject: { to: "DRAFT", perm: "standard:approve", decision: "REJECTED" }, publish: { to: "PUBLISHED", perm: "standard:approve", decision: "PUBLISHED" }, archive: { to: "ARCHIVED", perm: "standard:approve", decision: "WITHDRAWN" },
};
export async function transitionStandard(ctx: AuthContext, versionId: string, step: string, note: string | undefined, meta: ClientMeta) {
  gate(ctx); const s = STEP[step]; if (!s) throw new AppError("validation_error", 400);
  if (step === "reject" && (!note || note.trim().length < 5)) throw new AppError("reason_required", 400);
  return prisma.$transaction(async (tx) => {
    const v = await chain(tx, ctx, versionId);
    const cid = v.standard.countryId;
    need(ctx, s.perm, cid); await assertNotFrozen(ctx, cid);
    checkTransition({ from: v.status as ContentStatus, to: s.to, actorId: ctx.user.id, authorId: v.authorId });
    const en = v.translations.find((t) => t.lang === "en");
    if (step === "submit" && (!en || !en.title.trim() || ((en.body as unknown[]) ?? []).length === 0)) throw new AppError("fallback_missing", 409);
    if (step === "publish" && (!en || (en.status !== "REVIEWED" && en.status !== "APPROVED"))) throw new AppError("fallback_unreviewed", 409);
    const now = new Date();
    if (step === "publish") {
      const from = v.effectiveFrom ?? now;
      const prev = await tx.standardVersion.findMany({ where: { standardId: v.standardId, status: "PUBLISHED", id: { not: v.id } } });
      for (const p of prev) await tx.standardVersion.update({ where: { id: p.id }, data: { status: "ARCHIVED", effectiveTo: supersede(p.effectiveTo, from) } }); // history is kept, never deleted
      await tx.standardVersion.update({ where: { id: v.id }, data: { status: "PUBLISHED", effectiveFrom: from } });
      // distribution: tell everyone who works in the standard's country
      const emps = await tx.employment.findMany({ where: { endedAt: null, ...(cid ? { countryId: cid } : {}) }, select: { userId: true }, distinct: ["userId"], take: 20000 });
      if (emps.length) await tx.notification.createMany({ data: emps.map((e) => ({ userId: e.userId, type: "NEW_STANDARD" as const, payload: { standardId: v.standardId, versionId: v.id, code: v.standard.code } })) });
    } else {
      await tx.standardVersion.update({ where: { id: v.id }, data: { status: s.to } });
    }
    await tx.standardApproval.create({ data: { standardVersionId: v.id, approverId: ctx.user.id, decision: s.decision, comment: note?.trim().slice(0, 1000) } });
    await audit(tx, { actorId: ctx.user.id, action: `standard.version.${step}`, entityType: "StandardVersion", entityId: v.id, countryId: cid, ip: meta.ip, userAgent: meta.userAgent, before: { status: v.status }, after: { status: s.to } });
    return { status: step === "publish" ? "PUBLISHED" : s.to };
  });
}

export async function setStandardTranslationStatus(ctx: AuthContext, versionId: string, l: string, status: string, meta: ClientMeta) {
  gate(ctx); const lg = lang.parse(l); const st = z.enum(["DRAFT", "REVIEWED", "APPROVED"]).parse(status);
  return prisma.$transaction(async (tx) => {
    const v = await chain(tx, ctx, versionId);
    need(ctx, "standard:approve", v.standard.countryId); await assertNotFrozen(ctx, v.standard.countryId);
    if (v.authorId === ctx.user.id && st !== "DRAFT") throw new AppError("four_eyes", 403);
    if (v.status === "ARCHIVED" || !v.translations.some((t) => t.lang === lg)) throw nf();
    await tx.standardVersionTranslation.update({ where: { standardVersionId_lang: { standardVersionId: versionId, lang: lg } }, data: { status: st } });
    await audit(tx, { actorId: ctx.user.id, action: "standard.translation.status", entityType: "StandardVersion", entityId: versionId, countryId: v.standard.countryId, ip: meta.ip, userAgent: meta.userAgent, after: { lang: lg, status: st } });
    return { ok: true };
  });
}

// ═════════════ reading (everyone signed in) ═════════════
const listSchema = z.object({ type: z.enum(TYPES).optional(), q: z.string().max(80).optional() });
async function countryLang(tx: Tx, userId: string): Promise<Lang | null> {
  const e = await tx.employment.findFirst({ where: { userId, endedAt: null }, include: { country: { select: { defaultLang: true } } } });
  return (e?.country.defaultLang as Lang) ?? null;
}
const pick = (trs: { lang: string; status: string; title: string; body: unknown }[], L: Lang, cl: Lang | null) =>
  resolveContentLang(trs.map((t) => ({ ...t, lang: t.lang as Lang, status: t.status as TStatus })), { userLang: L, countryLang: cl, fallback: "en", allowMachine: allowMachine() });

/** Standards in force for this person (their country + global), with whether they have confirmed reading the current version. */
export async function listStandards(ctx: AuthContext, raw: unknown) {
  gate(ctx); const f = listSchema.parse(raw ?? {});
  const now = new Date();
  return withScope(ctx.scope, async (tx) => {
    const rows = await tx.standard.findMany({ where: { archivedAt: null, ...(f.type ? { type: f.type } : {}), ...(ctx.scope.isGlobal ? {} : { OR: [{ countryId: null }, { countryId: { in: ctx.scope.countryIds } }] }) }, orderBy: { code: "asc" },
      include: { versions: { where: { status: "PUBLISHED" }, include: { translations: true } } } });
    const cl = await countryLang(tx, ctx.user.id); const L = ctx.user.preferredLang as Lang;
    const acks = new Set((await tx.standardAck.findMany({ where: { userId: ctx.user.id } })).map((a) => a.standardVersionId));
    const out = [];
    for (const s of rows) {
      const cur = currentVersion(s.versions, now); if (!cur) continue;
      const hit = pick(cur.translations, L, cl); if (!hit) continue;
      if (f.q && !`${hit.tr.title} ${s.code}`.toLowerCase().includes(f.q.toLowerCase())) continue;
      out.push({ id: s.id, code: s.code, type: s.type, area: s.area, title: hit.tr.title, versionNo: cur.versionNo, effectiveFrom: cur.effectiveFrom, acknowledged: acks.has(cur.id), upcoming: !!upcomingVersion(s.versions, now) });
    }
    return out;
  });
}

export async function getStandardForReader(ctx: AuthContext, standardId: string) {
  gate(ctx); id.parse(standardId); const now = new Date();
  return withScope(ctx.scope, async (tx) => {
    const s = await tx.standard.findUnique({ where: { id: standardId }, include: { versions: { where: { status: { in: ["PUBLISHED", "ARCHIVED"] } }, orderBy: { versionNo: "desc" }, include: { translations: true, responsible: { select: { fullName: true } } } } } });
    if (!s || s.archivedAt || !visibleCountry(ctx, s.countryId)) throw nf();
    const cur = currentVersion(s.versions, now); if (!cur) throw nf();
    const hit = pick(cur.translations, ctx.user.preferredLang as Lang, await countryLang(tx, ctx.user.id)); if (!hit) throw nf();
    const ack = await tx.standardAck.findUnique({ where: { standardVersionId_userId: { standardVersionId: cur.id, userId: ctx.user.id } } });
    const up = upcomingVersion(s.versions, now);
    return { id: s.id, code: s.code, type: s.type, versionId: cur.id, versionNo: cur.versionNo, effectiveFrom: cur.effectiveFrom, responsible: cur.responsible.fullName, title: hit.tr.title, lang: hit.tr.lang, usedFallback: hit.usedFallback,
      blocks: hit.tr.body as unknown as Block[], acknowledgedAt: ack?.ackedAt ?? null, upcoming: up ? { versionNo: up.versionNo, effectiveFrom: up.effectiveFrom } : null,
      history: s.versions.map((v) => ({ versionNo: v.versionNo, status: v.status, effectiveFrom: v.effectiveFrom, effectiveTo: v.effectiveTo })) };
  });
}

export async function acknowledge(ctx: AuthContext, versionId: string, meta: ClientMeta) {
  gate(ctx); id.parse(versionId); const now = new Date();
  return withScope(ctx.scope, async (tx) => {
    const v = await tx.standardVersion.findUnique({ where: { id: versionId }, include: { standard: { include: { versions: true } } } });
    if (!v || !visibleCountry(ctx, v.standard.countryId) || currentVersion(v.standard.versions, now)?.id !== v.id) throw nf(); // only the version in force can be acknowledged
    await tx.standardAck.upsert({ where: { standardVersionId_userId: { standardVersionId: versionId, userId: ctx.user.id } }, create: { standardVersionId: versionId, userId: ctx.user.id }, update: {} });
    await audit(tx, { actorId: ctx.user.id, action: "standard.ack", entityType: "StandardVersion", entityId: versionId, countryId: v.standard.countryId, ip: meta.ip, userAgent: meta.userAgent });
    return { ok: true };
  });
}

/** Distribution report: how many people in the caller's scope have confirmed reading the current version, per restaurant. */
export async function ackReport(ctx: AuthContext, standardId: string) {
  gate(ctx); id.parse(standardId); const now = new Date();
  if (!ctx.grants.some((g) => ["COUNTRY_CEO", "REGIONAL_DIRECTOR", "RESTAURANT_DIRECTOR", "QUALITY_MANAGER", "OWNER"].includes(g.role))) throw forbidden();
  return withScope(ctx.scope, async (tx) => {
    const s = await tx.standard.findUnique({ where: { id: standardId }, include: { versions: true } });
    if (!s || !visibleCountry(ctx, s.countryId)) throw nf();
    const cur = currentVersion(s.versions, now); if (!cur) throw nf();
    const rs = await tx.restaurant.findMany({ where: { ...restaurantWhere(ctx.grants), archivedAt: null, ...(s.countryId ? { countryId: s.countryId } : {}) }, select: { id: true, code: true, name: true, regionId: true, countryId: true } });
    const shown = rs.filter((r) => can(ctx.grants, "analytics:read", { countryId: r.countryId, regionId: r.regionId, restaurantId: r.id }));
    const emps = await tx.employment.findMany({ where: { endedAt: null, restaurantId: { in: shown.map((r) => r.id) } }, select: { userId: true, restaurantId: true } });
    const acked = new Set((await tx.standardAck.findMany({ where: { standardVersionId: cur.id, userId: { in: emps.map((e) => e.userId) } } })).map((a) => a.userId));
    return { versionNo: cur.versionNo, restaurants: shown.map((r) => { const p = emps.filter((e) => e.restaurantId === r.id); return { code: r.code, name: r.name, ...ackStats(p.length, p.filter((e) => acked.has(e.userId)).length) }; }) };
  });
}
