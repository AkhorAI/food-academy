import { z } from "zod";
import { prisma, withScope } from "../../lib/db.ts";
import { audit } from "../../lib/audit.ts";
import { AppError, forbidden } from "../../lib/errors.ts";
import { can, type Permission, type Target } from "../../lib/rbac/permissions.ts";
import type { AuthContext, ClientMeta } from "../../lib/security/session.ts";
import { assertNotFrozen, invalidateControlCache } from "../platform/freeze.ts";
import { hashPassword } from "../../lib/security/password.ts";
import { newToken, sha256Hex } from "../../lib/security/tokens.ts";
import { LANGS } from "../../lib/i18n/config.ts";
import { USERNAME_RE } from "./validators.ts";

export function authorize(ctx: AuthContext, perm: Permission, target: Target = {}): void {
  if (ctx.gate !== "ok") throw new AppError("session_incomplete", 403);
  if (!can(ctx.grants, perm, target)) throw forbidden();
}

// ---------- schemas (server-side validation; never trust the browser) ----------
export const countryInput = z.object({
  code: z.string().regex(/^[A-Z]{2}$/, "ISO 3166-1 alpha-2"),
  name: z.string().trim().min(2).max(80),
  defaultLang: z.enum(LANGS),
  enabledLangs: z.array(z.enum(LANGS)).min(1),
  timezone: z.string().min(3).max(60).default("UTC"),
}).refine((v) => v.enabledLangs.includes(v.defaultLang), { message: "defaultLang must be enabled", path: ["defaultLang"] });

export const inviteInput = z.object({
  username: z.string().trim().toLowerCase().regex(USERNAME_RE).max(40),
  fullName: z.string().trim().min(2).max(120),
  preferredLang: z.enum(LANGS).default("en"),
});

export const freezeInput = z.object({
  kind: z.enum(["GLOBAL_FREEZE", "KILL_SWITCH", "COUNTRY_FREEZE"]),
  enabled: z.boolean(),
  reason: z.string().trim().min(10).max(500),
  countryId: z.string().optional(),
});

// ---------- countries ----------
export async function listCountries(ctx: AuthContext) {
  authorize(ctx, "analytics:read");
  return withScope(ctx.scope, (tx) =>
    tx.country.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { regions: true, restaurants: true } } },
    }),
  );
}

export async function createCountry(ctx: AuthContext, raw: unknown, meta: ClientMeta) {
  authorize(ctx, "country:manage");
  await assertNotFrozen(ctx);
  const input = countryInput.parse(raw);
  return withScope(ctx.scope, async (tx) => {
    if (await tx.country.findUnique({ where: { code: input.code } })) throw new AppError("country_exists", 409);
    const c = await tx.country.create({ data: input });
    await audit(tx, { actorId: ctx.user.id, action: "country.create", entityType: "Country", entityId: c.id, countryId: c.id, ip: meta.ip, userAgent: meta.userAgent, after: c });
    return c;
  });
}

export async function archiveCountry(ctx: AuthContext, id: string, reason: string, meta: ClientMeta) {
  authorize(ctx, "country:manage", { countryId: id });
  if (reason.trim().length < 10) throw new AppError("reason_required", 422);
  return withScope(ctx.scope, async (tx) => {
    const c = await tx.country.findUnique({ where: { id } });
    if (!c) throw new AppError("not_found", 404);
    if (c.archivedAt) throw new AppError("already_archived", 409);
    const active = await tx.restaurant.count({ where: { countryId: id, archivedAt: null } });
    if (active > 0) throw new AppError("country_has_active_restaurants", 409, { active });
    const updated = await tx.country.update({ where: { id }, data: { archivedAt: new Date() } }); // history is kept, never deleted
    await audit(tx, { actorId: ctx.user.id, action: "country.archive", entityType: "Country", entityId: id, countryId: id, ip: meta.ip, userAgent: meta.userAgent, before: c, after: updated, });
    return updated;
  });
}

/** Creates the Country CEO account WITHOUT a known password: returns a one-time invite link token (72 h). */
export async function inviteCountryCeo(ctx: AuthContext, countryId: string, raw: unknown, meta: ClientMeta) {
  authorize(ctx, "role:grant", { countryId });
  const input = inviteInput.parse(raw);
  const token = newToken();
  await withScope(ctx.scope, async (tx) => {
    const country = await tx.country.findUnique({ where: { id: countryId } });
    if (!country || country.archivedAt) throw new AppError("country_not_available", 404);
    if (await tx.user.findUnique({ where: { username: input.username }, select: { id: true } })) throw new AppError("username_taken", 409);
    const user = await tx.user.create({
      data: { username: input.username, fullName: input.fullName, preferredLang: input.preferredLang, passwordHash: await hashPassword(newToken(48)), mustChangePassword: true },
    });
    await tx.roleAssignment.create({
      data: { userId: user.id, role: "COUNTRY_CEO", scopeType: "COUNTRY", countryId, scopeKey: `COUNTRY_CEO|COUNTRY|${countryId}`, grantedById: ctx.user.id },
    });
    await tx.userInvite.create({ data: { userId: user.id, tokenHash: sha256Hex(token), createdById: ctx.user.id, expiresAt: new Date(Date.now() + 72 * 3600_000) } });
    await audit(tx, { actorId: ctx.user.id, action: "user.invite_country_ceo", entityType: "User", entityId: user.id, countryId, ip: meta.ip, userAgent: meta.userAgent, after: { username: input.username, role: "COUNTRY_CEO" } });
  });
  return { inviteToken: token, expiresInHours: 72 }; // shown once to the Owner; only its hash is stored
}

// ---------- freeze / kill switch ----------
export async function getFreezeOverview(ctx: AuthContext) {
  authorize(ctx, "system:freeze");
  const [control, countries] = await Promise.all([
    prisma.systemControl.findUnique({ where: { id: 1 } }),
    withScope(ctx.scope, (tx) => tx.country.findMany({ select: { id: true, name: true, code: true, frozenAt: true }, orderBy: { name: "asc" } })),
  ]);
  return { control: control ?? { id: 1, globalFreeze: false, killSwitch: false, reason: null, updatedAt: new Date() }, countries };
}

export async function setFreeze(ctx: AuthContext, raw: unknown, meta: ClientMeta) {
  authorize(ctx, "system:freeze");
  const input = freezeInput.parse(raw);
  if (input.kind === "COUNTRY_FREEZE" && !input.countryId) throw new AppError("country_required", 422);
  await withScope(ctx.scope, async (tx) => {
    if (input.kind === "COUNTRY_FREEZE") {
      await tx.country.update({ where: { id: input.countryId! }, data: { frozenAt: input.enabled ? new Date() : null } });
    } else {
      const data = input.kind === "GLOBAL_FREEZE" ? { globalFreeze: input.enabled } : { killSwitch: input.enabled };
      await tx.systemControl.upsert({ where: { id: 1 }, update: { ...data, reason: input.reason }, create: { id: 1, ...data, reason: input.reason } });
    }
    await tx.freezeEvent.create({
      data: { scopeType: input.kind === "COUNTRY_FREEZE" ? "COUNTRY" : "GLOBAL", countryId: input.countryId ?? null, enabled: input.enabled, reason: input.reason, actorId: ctx.user.id },
    });
    await audit(tx, { actorId: ctx.user.id, action: `system.${input.kind.toLowerCase()}.${input.enabled ? "on" : "off"}`, entityType: "SystemControl", entityId: input.countryId ?? "1", countryId: input.countryId ?? null, ip: meta.ip, userAgent: meta.userAgent, after: { reason: input.reason } });
  });
  invalidateControlCache();
  // Kill switch: end every non-owner session right away.
  if (input.kind === "KILL_SWITCH" && input.enabled) {
    await prisma.$executeRaw`UPDATE "Session" s SET "revokedAt" = now() WHERE s."revokedAt" IS NULL AND NOT EXISTS (
      SELECT 1 FROM "RoleAssignment" r WHERE r."userId" = s."userId" AND r."scopeType" = 'GLOBAL' AND r."revokedAt" IS NULL)`;
  }
}

// ---------- audit log ----------
export async function listAuditLogs(ctx: AuthContext, q: { before?: string; limit?: number; action?: string }) {
  authorize(ctx, "audit-log:read");
  const take = Math.min(Math.max(q.limit ?? 50, 1), 200);
  const rows = await withScope(ctx.scope, (tx) =>
    tx.auditLog.findMany({
      where: { ...(q.before ? { id: { lt: BigInt(q.before) } } : {}), ...(q.action ? { action: { startsWith: q.action } } : {}) },
      orderBy: { id: "desc" }, take: take + 1,
      include: { actor: { select: { username: true, fullName: true } } },
    }),
  );
  const page = rows.slice(0, take);
  return {
    items: page.map((r) => ({ id: r.id.toString(), action: r.action, entityType: r.entityType, entityId: r.entityId, actor: r.actor?.username ?? null, ip: r.ip, createdAt: r.createdAt.toISOString() })),
    nextBefore: rows.length > take ? page[page.length - 1].id.toString() : null,
  };
}

/** Returns the id of the first tampered row, or null if the whole hash chain verifies. */
export async function verifyAuditChain(ctx: AuthContext): Promise<{ brokenAtId: string | null }> {
  authorize(ctx, "audit-log:read");
  if (!ctx.scope.isGlobal) throw forbidden(); // the chain is global; only global-scope users may verify it
  const r = await prisma.$queryRaw<{ audit_verify_chain: bigint | null }[]>`SELECT audit_verify_chain()`;
  const v = r[0]?.audit_verify_chain;
  return { brokenAtId: v === null || v === undefined ? null : v.toString() };
}

// ---------- dashboard (real numbers only) ----------
export async function ownerDashboard(ctx: AuthContext) {
  authorize(ctx, "analytics:read");
  const [countries, regions, restaurants, activeSessions, openFindings] = await withScope(ctx.scope, (tx) =>
    Promise.all([
      tx.country.count({ where: { archivedAt: null } }),
      tx.region.count({ where: { archivedAt: null } }),
      tx.restaurant.count({ where: { archivedAt: null } }),
      tx.session.count({ where: { revokedAt: null, expiresAt: { gt: new Date() } } }),
      tx.correctiveAction.count({ where: { status: { in: ["OPEN", "IN_PROGRESS", "OVERDUE"] } } }),
    ]),
  );
  const users = await prisma.user.count({ where: { status: "ACTIVE" } });
  return { countries, regions, restaurants, users, activeSessions, openFindings };
}
