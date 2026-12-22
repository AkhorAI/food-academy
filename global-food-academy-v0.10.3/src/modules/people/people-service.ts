import { z } from "zod";
import { prisma, withScope, type Tx } from "../../lib/db.ts";
import { audit } from "../../lib/audit.ts";
import { AppError, forbidden } from "../../lib/errors.ts";
import { type Grant, type Role } from "../../lib/rbac/permissions.ts";
import { canGrantRole, canManageUser, grantableRoles, MANAGER_ROLES, RESTAURANT_ROLES, ROLE_SCOPE, scopeKeyOf, type RoleTarget } from "../../lib/rbac/roles.ts";
import { regionWhere, restaurantWhere, roleAssignmentWhere } from "../../lib/rbac/scope.ts";
import { hashPassword } from "../../lib/security/password.ts";
import { newToken, sha256Hex } from "../../lib/security/tokens.ts";
import { loadGrants, revokeAllSessions, type AuthContext, type ClientMeta } from "../../lib/security/session.ts";
import { assertNotFrozen } from "../platform/freeze.ts";
import { LANGS } from "../../lib/i18n/config.ts";
import { USERNAME_RE, isValidName, isValidPhone, normalizeUsername, normalizeName, validHireDate } from "../org/validators.ts";

// ───────────── validation ─────────────
const username = z.string().transform(normalizeUsername).pipe(z.string().regex(USERNAME_RE).max(40));
const fullName = z.string().transform(normalizeName).refine(isValidName, "invalid_name");
const phone = z.string().trim().refine((v) => v === "" || isValidPhone(v), "invalid_phone").transform((v) => v || undefined).optional();
const date = z.string().refine((s) => !Number.isNaN(Date.parse(s)), "invalid_date").transform((s) => new Date(s)).refine((d) => validHireDate(d), "invalid_date");
const reason = z.string().trim().min(10).max(500);
const id = z.string().min(8).max(64);

export const inviteSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("EMPLOYEE"), username, fullName, phone, preferredLang: z.enum(LANGS).default("en"), restaurantId: id, positionId: id, role: z.enum(["RESTAURANT_DIRECTOR", "SHIFT_MANAGER", "STAFF"]), hiredAt: date }),
  z.object({ kind: z.literal("MANAGER"), username, fullName, phone, preferredLang: z.enum(LANGS).default("en"), role: z.enum(["REGIONAL_DIRECTOR", "CONTENT_AUTHOR", "CONTENT_REVIEWER", "TRAINING_MANAGER", "QUALITY_MANAGER", "AUDITOR"]), countryId: id, regionId: id.optional() }),
]);
const transferSchema = z.object({ toRestaurantId: id, positionId: id.optional(), effectiveDate: date.optional(), reason });
const positionSchema = z.object({ positionId: id, effectiveDate: date.optional() });
const terminateSchema = z.object({ reason, effectiveDate: date.optional() });
const rehireSchema = z.object({ restaurantId: id, positionId: id, role: z.enum(["RESTAURANT_DIRECTOR", "SHIFT_MANAGER", "STAFF"]), hiredAt: date });
const suspendSchema = z.object({ suspend: z.boolean(), reason });
const roleSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("SET_RESTAURANT_ROLE"), role: z.enum(["RESTAURANT_DIRECTOR", "SHIFT_MANAGER", "STAFF"]) }),
  z.object({ action: z.literal("GRANT"), role: z.enum(["REGIONAL_DIRECTOR", "CONTENT_AUTHOR", "CONTENT_REVIEWER", "TRAINING_MANAGER", "QUALITY_MANAGER", "AUDITOR"]), countryId: id, regionId: id.optional() }),
  z.object({ action: z.literal("REVOKE"), role: z.enum(["REGIONAL_DIRECTOR", "CONTENT_AUTHOR", "CONTENT_REVIEWER", "TRAINING_MANAGER", "QUALITY_MANAGER", "AUDITOR"]), countryId: id, regionId: id.optional() }),
]);
const resetMfaSchema = z.object({ reason });
export const listSchema = z.object({
  q: z.string().trim().max(80).optional(), restaurantId: id.optional(),
  role: z.enum(["COUNTRY_CEO", "REGIONAL_DIRECTOR", "RESTAURANT_DIRECTOR", "SHIFT_MANAGER", "STAFF", "CONTENT_AUTHOR", "CONTENT_REVIEWER", "TRAINING_MANAGER", "QUALITY_MANAGER", "AUDITOR"]).optional(),
  status: z.enum(["ACTIVE", "SUSPENDED", "ARCHIVED"]).default("ACTIVE"),
  page: z.coerce.number().int().min(1).max(10_000).default(1), pageSize: z.coerce.number().int().min(5).max(100).default(25),
});

// ───────────── helpers ─────────────
function gate(ctx: AuthContext) { if (ctx.gate !== "ok") throw new AppError("session_incomplete", 403); }
async function unique<T>(fn: () => Promise<T>, code: string): Promise<T> {
  try { return await fn(); } catch (e) { if ((e as { code?: string })?.code === "P2002") throw new AppError(code, 409); throw e; }
}
const notFound = () => new AppError("not_found", 404);

async function isVisible(tx: Tx, ctx: AuthContext, userId: string): Promise<boolean> {
  if (ctx.scope.isGlobal) return !!(await tx.user.findUnique({ where: { id: userId }, select: { id: true } }));
  const [e, r] = await Promise.all([
    tx.employment.count({ where: { userId, restaurant: restaurantWhere(ctx.grants) } }),
    tx.roleAssignment.count({ where: { userId, ...roleAssignmentWhere(ctx.grants) } }),
  ]);
  return e + r > 0;
}

/** Visible AND administrable: not yourself, and the actor outranks every grant the person holds (read WITHOUT RLS so hidden grants count). */
async function requireManageable(ctx: AuthContext, tx: Tx, userId: string): Promise<Grant[]> {
  gate(ctx);
  if (userId === ctx.user.id) throw new AppError("self_modification", 403);
  if (!(await isVisible(tx, ctx, userId))) throw notFound();
  const target = await loadGrants(userId);
  if (!canManageUser(ctx.grants, target)) throw new AppError("hierarchy_violation", 403);
  return target;
}

async function resolveRestaurant(tx: Tx, ctx: AuthContext, restaurantId: string) {
  const r = await tx.restaurant.findFirst({ where: { AND: [{ id: restaurantId }, restaurantWhere(ctx.grants)] }, include: { region: true, country: true } });
  if (!r) throw notFound();
  if (r.archivedAt || r.region.archivedAt || r.country.archivedAt) throw new AppError("region_not_available", 409);
  return r;
}
const restaurantTarget = (r: { countryId: string; regionId: string; id: string }): RoleTarget => ({ countryId: r.countryId, regionId: r.regionId, restaurantId: r.id });

async function grantRole(tx: Tx, userId: string, role: Role, t: RoleTarget, byId: string) {
  const scopeType = ROLE_SCOPE[role];
  const data = {
    role, scopeType,
    countryId: scopeType === "GLOBAL" ? null : t.countryId ?? null,
    regionId: scopeType === "REGION" || scopeType === "RESTAURANT" ? t.regionId ?? null : null,
    restaurantId: scopeType === "RESTAURANT" ? t.restaurantId ?? null : null,
  };
  const scopeKey = scopeKeyOf(role, t);
  // upsert: a previously revoked grant is re-activated instead of violating the (userId, scopeKey) unique key
  return tx.roleAssignment.upsert({ where: { userId_scopeKey: { userId, scopeKey } }, update: { ...data, revokedAt: null, grantedById: byId }, create: { userId, scopeKey, grantedById: byId, ...data } });
}
const revokeRoles = (tx: Tx, where: Record<string, unknown>) => tx.roleAssignment.updateMany({ where: { revokedAt: null, ...where }, data: { revokedAt: new Date() } });

async function newInvite(tx: Tx, userId: string, createdById: string): Promise<string> {
  await tx.userInvite.updateMany({ where: { userId, usedAt: null, expiresAt: { gt: new Date() } }, data: { expiresAt: new Date() } }); // old links die
  const token = newToken();
  await tx.userInvite.create({ data: { userId, tokenHash: sha256Hex(token), createdById, expiresAt: new Date(Date.now() + 72 * 3600_000) } });
  return token;
}

/** Position -> courses: hired / transferred people get the published courses of their new position (Stage 5 supplies the courses). */
export async function autoAssignPrograms(tx: Tx, userId: string, positionId: string, countryId: string, now = new Date()): Promise<number> {
  const programs = await tx.programTemplate.findMany({ where: { positionId, course: { status: "PUBLISHED", archivedAt: null, OR: [{ countryId: null }, { countryId }] } } });
  for (const p of programs)
    await tx.assignment.upsert({
      where: { userId_courseId: { userId, courseId: p.courseId } }, update: {},
      create: { userId, courseId: p.courseId, source: "POSITION_AUTO", dueAt: p.dueInDays ? new Date(now.getTime() + p.dueInDays * 86_400_000) : null },
    });
  return programs.length;
}

async function activeEmployment(tx: Tx, ctx: AuthContext, userId: string) {
  const e = await tx.employment.findFirst({ where: { userId, endedAt: null, restaurant: restaurantWhere(ctx.grants) }, include: { restaurant: true } });
  if (!e) throw new AppError("no_active_employment", 409);
  return e;
}
const baseAudit = (ctx: AuthContext, meta: ClientMeta) => ({ actorId: ctx.user.id, ip: meta.ip, userAgent: meta.userAgent });

// ───────────── create / invite ─────────────
export async function inviteUser(ctx: AuthContext, raw: unknown, meta: ClientMeta) {
  gate(ctx);
  const input = inviteSchema.parse(raw);
  return unique(() => withScope(ctx.scope, async (tx) => {
    let target: RoleTarget; let countryId: string; let restaurantId: string | null = null;
    if (input.kind === "EMPLOYEE") {
      const rest = await resolveRestaurant(tx, ctx, input.restaurantId);
      target = restaurantTarget(rest); countryId = rest.countryId; restaurantId = rest.id;
      const pos = await tx.position.findUnique({ where: { id: input.positionId } });
      if (!pos) throw new AppError("position_not_found", 404);
    } else {
      const c = await tx.country.findUnique({ where: { id: input.countryId } });
      if (!c || c.archivedAt) throw new AppError("country_not_available", 404);
      let regionId: string | null = null;
      if (ROLE_SCOPE[input.role] === "REGION") {
        if (!input.regionId) throw new AppError("validation_error", 422);
        const reg = await tx.region.findFirst({ where: { AND: [{ id: input.regionId, countryId: c.id, archivedAt: null }, regionWhere(ctx.grants)] } });
        if (!reg) throw new AppError("region_not_available", 404);
        regionId = reg.id;
      }
      target = { countryId: c.id, regionId }; countryId = c.id;
    }
    if (!canGrantRole(ctx.grants, input.role, target)) throw new AppError("hierarchy_violation", 403);
    await assertNotFrozen(ctx, countryId);
    if (await tx.user.findUnique({ where: { username: input.username }, select: { id: true } })) throw new AppError("username_taken", 409);

    const user = await tx.user.create({ data: { username: input.username, fullName: input.fullName, phone: input.phone ?? null, preferredLang: input.preferredLang, passwordHash: await hashPassword(newToken(48)), mustChangePassword: true } });
    await grantRole(tx, user.id, input.role, target, ctx.user.id);
    let assigned = 0;
    if (input.kind === "EMPLOYEE") {
      await tx.employment.create({ data: { userId: user.id, restaurantId: restaurantId!, countryId, positionId: input.positionId, hiredAt: input.hiredAt } });
      assigned = await autoAssignPrograms(tx, user.id, input.positionId, countryId);
    }
    const token = await newInvite(tx, user.id, ctx.user.id);
    await audit(tx, { ...baseAudit(ctx, meta), action: "user.invite", entityType: "User", entityId: user.id, countryId, restaurantId, after: { username: input.username, role: input.role, kind: input.kind, programsAssigned: assigned } });
    return { userId: user.id, inviteToken: token, expiresInHours: 72, programsAssigned: assigned };
  }), "username_taken");
}

// ───────────── employment changes ─────────────
export async function transferEmployee(ctx: AuthContext, userId: string, raw: unknown, meta: ClientMeta) {
  const input = transferSchema.parse(raw);
  return withScope(ctx.scope, async (tx) => {
    const targetGrants = await requireManageable(ctx, tx, userId);
    const cur = await activeEmployment(tx, ctx, userId);
    if (cur.restaurantId === input.toRestaurantId) throw new AppError("same_restaurant", 409);
    const to = await resolveRestaurant(tx, ctx, input.toRestaurantId);
    if (to.countryId !== cur.countryId && !ctx.scope.isGlobal) throw forbidden(); // cross-country moves are Owner-only
    await assertNotFrozen(ctx, cur.countryId); await assertNotFrozen(ctx, to.countryId);
    const restRoles = targetGrants.filter((g) => g.scopeType === "RESTAURANT" && g.restaurantId === cur.restaurantId);
    for (const g of restRoles) if (!canGrantRole(ctx.grants, g.role, restaurantTarget(to))) throw new AppError("hierarchy_violation", 403);
    const when = input.effectiveDate ?? new Date();
    if (when < cur.hiredAt) throw new AppError("invalid_date", 422);
    const positionId = input.positionId ?? cur.positionId;
    await tx.employment.update({ where: { id: cur.id }, data: { endedAt: when, endReason: `transfer: ${input.reason}` } });
    const next = await tx.employment.create({ data: { userId, restaurantId: to.id, countryId: to.countryId, positionId, hiredAt: when } });
    await revokeRoles(tx, { userId, restaurantId: cur.restaurantId });
    for (const g of restRoles) await grantRole(tx, userId, g.role, restaurantTarget(to), ctx.user.id);
    const assigned = await autoAssignPrograms(tx, userId, positionId, to.countryId);
    await audit(tx, { ...baseAudit(ctx, meta), action: "employment.transfer", entityType: "User", entityId: userId, countryId: to.countryId, restaurantId: to.id, before: { restaurantId: cur.restaurantId, positionId: cur.positionId }, after: { restaurantId: to.id, positionId, programsAssigned: assigned, reason: input.reason } });
    return next;
  });
}

export async function changePosition(ctx: AuthContext, userId: string, raw: unknown, meta: ClientMeta) {
  const input = positionSchema.parse(raw);
  return withScope(ctx.scope, async (tx) => {
    await requireManageable(ctx, tx, userId);
    const cur = await activeEmployment(tx, ctx, userId);
    if (cur.positionId === input.positionId) throw new AppError("already_in_state", 409);
    if (!(await tx.position.findUnique({ where: { id: input.positionId } }))) throw new AppError("position_not_found", 404);
    await assertNotFrozen(ctx, cur.countryId);
    const when = input.effectiveDate ?? new Date();
    if (when < cur.hiredAt) throw new AppError("invalid_date", 422);
    await tx.employment.update({ where: { id: cur.id }, data: { endedAt: when, endReason: "position change" } });
    const next = await tx.employment.create({ data: { userId, restaurantId: cur.restaurantId, countryId: cur.countryId, positionId: input.positionId, hiredAt: when } });
    const assigned = await autoAssignPrograms(tx, userId, input.positionId, cur.countryId);
    await audit(tx, { ...baseAudit(ctx, meta), action: "employment.position_change", entityType: "User", entityId: userId, countryId: cur.countryId, restaurantId: cur.restaurantId, before: { positionId: cur.positionId }, after: { positionId: input.positionId, programsAssigned: assigned } });
    return next;
  });
}

export async function terminateEmployee(ctx: AuthContext, userId: string, raw: unknown, meta: ClientMeta) {
  const input = terminateSchema.parse(raw);
  const res = await withScope(ctx.scope, async (tx) => {
    await requireManageable(ctx, tx, userId);
    const cur = await activeEmployment(tx, ctx, userId);
    await assertNotFrozen(ctx, cur.countryId);
    const when = input.effectiveDate ?? new Date();
    if (when < cur.hiredAt) throw new AppError("invalid_date", 422);
    await tx.employment.update({ where: { id: cur.id }, data: { endedAt: when, endReason: input.reason } });
    await revokeRoles(tx, { userId, restaurantId: cur.restaurantId });
    // Count INSIDE the transaction (a separate connection would still see the roles we just revoked).
    // requireManageable() already proved every grant of this person lies within the actor's reach, so RLS hides none of them.
    const remaining = await tx.roleAssignment.count({ where: { userId, revokedAt: null } });
    const archived = remaining === 0; // no other role anywhere -> archive the account (history stays)
    if (archived) await tx.user.update({ where: { id: userId }, data: { status: "ARCHIVED", archivedAt: new Date() } });
    await audit(tx, { ...baseAudit(ctx, meta), action: "employment.terminate", entityType: "User", entityId: userId, countryId: cur.countryId, restaurantId: cur.restaurantId, before: { restaurantId: cur.restaurantId, positionId: cur.positionId }, after: { archived, reason: input.reason } });
    return { archived };
  });
  await revokeAllSessions(userId); // after commit: the person is logged out everywhere immediately
  return res;
}

export async function rehire(ctx: AuthContext, userId: string, raw: unknown, meta: ClientMeta) {
  const input = rehireSchema.parse(raw);
  return withScope(ctx.scope, async (tx) => {
    gate(ctx);
    if (userId === ctx.user.id) throw new AppError("self_modification", 403);
    if (!(await isVisible(tx, ctx, userId))) throw notFound();
    const u = await tx.user.findUnique({ where: { id: userId } });
    if (!u || u.status !== "ARCHIVED") throw new AppError("user_not_archived", 409);
    if ((await loadGrants(userId)).length > 0) throw new AppError("hierarchy_violation", 403);
    const rest = await resolveRestaurant(tx, ctx, input.restaurantId);
    if (!canGrantRole(ctx.grants, input.role, restaurantTarget(rest))) throw new AppError("hierarchy_violation", 403);
    await assertNotFrozen(ctx, rest.countryId);
    if (!(await tx.position.findUnique({ where: { id: input.positionId } }))) throw new AppError("position_not_found", 404);
    await tx.user.update({ where: { id: userId }, data: { status: "ACTIVE", archivedAt: null, mustChangePassword: true, passwordHash: await hashPassword(newToken(48)), failedLogins: 0, lockedUntil: null } });
    await tx.employment.create({ data: { userId, restaurantId: rest.id, countryId: rest.countryId, positionId: input.positionId, hiredAt: input.hiredAt } });
    await grantRole(tx, userId, input.role, restaurantTarget(rest), ctx.user.id);
    const assigned = await autoAssignPrograms(tx, userId, input.positionId, rest.countryId);
    const token = await newInvite(tx, userId, ctx.user.id);
    await audit(tx, { ...baseAudit(ctx, meta), action: "employment.rehire", entityType: "User", entityId: userId, countryId: rest.countryId, restaurantId: rest.id, after: { role: input.role, programsAssigned: assigned } });
    return { inviteToken: token, expiresInHours: 72 };
  });
}

// ───────────── account administration ─────────────
export async function setSuspended(ctx: AuthContext, userId: string, raw: unknown, meta: ClientMeta) {
  const input = suspendSchema.parse(raw);
  const res = await withScope(ctx.scope, async (tx) => {
    await requireManageable(ctx, tx, userId);
    const u = await tx.user.findUnique({ where: { id: userId } });
    if (!u) throw notFound();
    const want = input.suspend ? "SUSPENDED" : "ACTIVE";
    if (u.status === "ARCHIVED") throw new AppError("user_archived", 409);
    if (u.status === want) throw new AppError("already_in_state", 409);
    await tx.user.update({ where: { id: userId }, data: { status: want } });
    await audit(tx, { ...baseAudit(ctx, meta), action: input.suspend ? "user.suspend" : "user.unsuspend", entityType: "User", entityId: userId, before: { status: u.status }, after: { status: want, reason: input.reason } });
  });
  if (input.suspend) await revokeAllSessions(userId);
  return res;
}

export async function resendInvite(ctx: AuthContext, userId: string, meta: ClientMeta) {
  return withScope(ctx.scope, async (tx) => {
    await requireManageable(ctx, tx, userId);
    const u = await tx.user.findUnique({ where: { id: userId } });
    if (!u || u.status !== "ACTIVE" || !u.mustChangePassword) throw new AppError("no_pending_invite", 409);
    const token = await newInvite(tx, userId, ctx.user.id);
    await audit(tx, { ...baseAudit(ctx, meta), action: "user.invite_resend", entityType: "User", entityId: userId });
    return { inviteToken: token, expiresInHours: 72 };
  });
}

export async function unlockUser(ctx: AuthContext, userId: string, meta: ClientMeta) {
  return withScope(ctx.scope, async (tx) => {
    await requireManageable(ctx, tx, userId);
    await tx.user.update({ where: { id: userId }, data: { failedLogins: 0, lockedUntil: null } });
    await audit(tx, { ...baseAudit(ctx, meta), action: "user.unlock", entityType: "User", entityId: userId });
  });
}

/** Lost authenticator + no recovery codes: wipes 2FA so the person must enrol again at next login. Reason is mandatory and audited. */
export async function resetMfa(ctx: AuthContext, userId: string, raw: unknown, meta: ClientMeta) {
  const input = resetMfaSchema.parse(raw);
  await withScope(ctx.scope, async (tx) => {
    await requireManageable(ctx, tx, userId);
    await tx.twoFactorSecret.deleteMany({ where: { userId } });
    await tx.recoveryCode.deleteMany({ where: { userId } });
    await tx.user.update({ where: { id: userId }, data: { twoFactorEnabled: false } });
    await audit(tx, { ...baseAudit(ctx, meta), action: "user.mfa_reset", entityType: "User", entityId: userId, after: { reason: input.reason } });
  });
  await revokeAllSessions(userId);
}

// ───────────── roles ─────────────
export async function changeRole(ctx: AuthContext, userId: string, raw: unknown, meta: ClientMeta) {
  const input = roleSchema.parse(raw);
  return withScope(ctx.scope, async (tx) => {
    const current = await requireManageable(ctx, tx, userId);
    if (input.action === "SET_RESTAURANT_ROLE") {
      const cur = await activeEmployment(tx, ctx, userId);
      const target = restaurantTarget(cur.restaurant);
      if (!canGrantRole(ctx.grants, input.role, target)) throw new AppError("hierarchy_violation", 403);
      await assertNotFrozen(ctx, cur.countryId);
      const before = current.filter((g) => g.scopeType === "RESTAURANT" && g.restaurantId === cur.restaurantId).map((g) => g.role);
      if (before.length === 1 && before[0] === input.role) throw new AppError("already_in_state", 409);
      await revokeRoles(tx, { userId, restaurantId: cur.restaurantId, role: { in: [...RESTAURANT_ROLES] } });
      await grantRole(tx, userId, input.role, target, ctx.user.id);
      await audit(tx, { ...baseAudit(ctx, meta), action: "role.set_restaurant_role", entityType: "User", entityId: userId, countryId: cur.countryId, restaurantId: cur.restaurantId, before: { roles: before }, after: { role: input.role } });
      return { ok: true };
    }
    const c = await tx.country.findUnique({ where: { id: input.countryId } });
    if (!c || c.archivedAt) throw new AppError("country_not_available", 404);
    let regionId: string | null = null;
    if (ROLE_SCOPE[input.role] === "REGION") {
      if (!input.regionId) throw new AppError("validation_error", 422);
      const reg = await tx.region.findFirst({ where: { AND: [{ id: input.regionId, countryId: c.id }, regionWhere(ctx.grants)] } });
      if (!reg) throw new AppError("region_not_available", 404);
      regionId = reg.id;
    }
    const target: RoleTarget = { countryId: c.id, regionId };
    if (!canGrantRole(ctx.grants, input.role, target)) throw new AppError("hierarchy_violation", 403);
    await assertNotFrozen(ctx, c.id);
    if (input.action === "GRANT") {
      await grantRole(tx, userId, input.role, target, ctx.user.id);
    } else {
      const r = await revokeRoles(tx, { userId, scopeKey: scopeKeyOf(input.role, target) });
      if (r.count !== 1) throw notFound();
    }
    await audit(tx, { ...baseAudit(ctx, meta), action: input.action === "GRANT" ? "role.grant" : "role.revoke", entityType: "User", entityId: userId, countryId: c.id, after: { role: input.role, scope: ROLE_SCOPE[input.role], regionId } });
    return { ok: true };
  });
}

// ───────────── reads ─────────────
const USER_PUBLIC = { id: true, username: true, fullName: true, phone: true, preferredLang: true, status: true, twoFactorEnabled: true, mustChangePassword: true, lockedUntil: true, createdAt: true } as const; // never passwordHash

export async function listPeople(ctx: AuthContext, rawQuery: unknown) {
  gate(ctx);
  const q = listSchema.parse(rawQuery);
  return withScope(ctx.scope, async (tx) => {
    const empWhere = { restaurant: restaurantWhere(ctx.grants), ...(q.restaurantId ? { restaurantId: q.restaurantId } : {}) };
    let ids: string[];
    if (q.role) {
      const rows = await tx.roleAssignment.findMany({ where: { revokedAt: null, role: q.role, ...roleAssignmentWhere(ctx.grants), ...(q.restaurantId ? { restaurantId: q.restaurantId } : {}) }, select: { userId: true }, distinct: ["userId"] });
      ids = rows.map((r) => r.userId);
    } else {
      const [emp, ra] = await Promise.all([
        tx.employment.findMany({ where: empWhere, select: { userId: true }, distinct: ["userId"] }),
        q.restaurantId ? Promise.resolve([] as { userId: string }[]) : tx.roleAssignment.findMany({ where: roleAssignmentWhere(ctx.grants), select: { userId: true }, distinct: ["userId"] }),
      ]);
      ids = [...new Set([...emp, ...ra].map((r) => r.userId))];
    }
    const where = { id: { in: ids }, status: q.status, ...(q.q ? { OR: [{ fullName: { contains: q.q, mode: "insensitive" as const } }, { username: { contains: q.q, mode: "insensitive" as const } }] } : {}) };
    const [total, users] = await Promise.all([
      tx.user.count({ where }),
      tx.user.findMany({ where, select: USER_PUBLIC, orderBy: [{ fullName: "asc" }, { id: "asc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    const pageIds = users.map((u) => u.id);
    const [emps, roles] = await Promise.all([
      tx.employment.findMany({ where: { userId: { in: pageIds }, endedAt: null, restaurant: restaurantWhere(ctx.grants) }, include: { restaurant: { select: { id: true, code: true, name: true } }, position: { select: { code: true, nameEn: true } } } }),
      tx.roleAssignment.findMany({ where: { userId: { in: pageIds }, revokedAt: null, ...roleAssignmentWhere(ctx.grants) }, select: { userId: true, role: true } }),
    ]);
    return {
      total, page: q.page, pageSize: q.pageSize,
      items: users.map((u) => ({ ...u, lockedUntil: u.lockedUntil?.toISOString() ?? null, createdAt: u.createdAt.toISOString(), employment: emps.find((e) => e.userId === u.id) ?? null, roles: roles.filter((r) => r.userId === u.id).map((r) => r.role) })),
    };
  });
}

export async function getPerson(ctx: AuthContext, userId: string) {
  gate(ctx);
  const detail = await withScope(ctx.scope, async (tx) => {
    if (!(await isVisible(tx, ctx, userId))) throw notFound();
    const [user, employments, roles, history] = await Promise.all([
      tx.user.findUnique({ where: { id: userId }, select: USER_PUBLIC }),
      tx.employment.findMany({ where: { userId, restaurant: restaurantWhere(ctx.grants) }, orderBy: { hiredAt: "desc" }, include: { restaurant: { select: { id: true, code: true, name: true } }, position: { select: { id: true, code: true, nameEn: true } } } }),
      tx.roleAssignment.findMany({ where: { userId, revokedAt: null, ...roleAssignmentWhere(ctx.grants) }, select: { role: true, scopeType: true, countryId: true, regionId: true, restaurantId: true } }),
      tx.auditLog.findMany({ where: { entityType: "User", entityId: userId }, orderBy: { id: "desc" }, take: 25, include: { actor: { select: { username: true } } } }),
    ]);
    if (!user) throw notFound();
    return { user, employments, roles, history };
  });
  const allGrants = await loadGrants(userId);
  const self = userId === ctx.user.id;
  const manageable = !self && canManageUser(ctx.grants, allGrants);
  return {
    user: { ...detail.user, lockedUntil: detail.user.lockedUntil?.toISOString() ?? null, createdAt: detail.user.createdAt.toISOString() },
    employments: detail.employments.map((e) => ({ id: e.id, restaurant: e.restaurant, position: e.position, hiredAt: e.hiredAt.toISOString(), endedAt: e.endedAt?.toISOString() ?? null, endReason: e.endReason })),
    roles: detail.roles,
    history: detail.history.map((h) => ({ id: h.id.toString(), action: h.action, actor: h.actor?.username ?? null, createdAt: h.createdAt.toISOString() })),
    manageable, self,
  };
}

/** Options for the "add person" form: only what THIS actor may actually grant. */
export async function peopleFormOptions(ctx: AuthContext) {
  gate(ctx);
  return withScope(ctx.scope, async (tx) => {
    const [restaurants, regions, countries, positions] = await Promise.all([
      tx.restaurant.findMany({ where: { AND: [{ archivedAt: null }, restaurantWhere(ctx.grants)] }, select: { id: true, code: true, name: true, countryId: true, regionId: true }, orderBy: { name: "asc" } }),
      tx.region.findMany({ where: { AND: [{ archivedAt: null }, regionWhere(ctx.grants)] }, select: { id: true, name: true, countryId: true }, orderBy: { name: "asc" } }),
      tx.country.findMany({ where: { archivedAt: null }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }),
      tx.position.findMany({ select: { id: true, code: true, nameEn: true, isKitchen: true }, orderBy: { nameEn: "asc" } }),
    ]);
    const empRoles = new Set<Role>(RESTAURANT_ROLES);
    const rest = restaurants.map((r) => ({ id: r.id, code: r.code, name: r.name, roles: grantableRoles(ctx.grants, { countryId: r.countryId, regionId: r.regionId, restaurantId: r.id }).filter((x) => empRoles.has(x)) })).filter((r) => r.roles.length);
    const mgrRoles = new Set<Role>(MANAGER_ROLES);
    const managerTargets = [
      ...countries.map((c) => ({ countryId: c.id, countryName: `${c.code} · ${c.name}`, regionId: null as string | null, regionName: null as string | null, roles: grantableRoles(ctx.grants, { countryId: c.id }).filter((x) => mgrRoles.has(x) && ROLE_SCOPE[x] === "COUNTRY") })),
      ...regions.map((g) => { const c = countries.find((x) => x.id === g.countryId); return { countryId: g.countryId, countryName: c ? `${c.code} · ${c.name}` : "", regionId: g.id as string | null, regionName: g.name as string | null, roles: grantableRoles(ctx.grants, { countryId: g.countryId, regionId: g.id }).filter((x) => ROLE_SCOPE[x] === "REGION") }; }),
    ].filter((t) => t.roles.length);
    return { restaurants: rest, managerTargets, positions };
  });
}
