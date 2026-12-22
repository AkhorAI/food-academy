import { z } from "zod";
import { withScope, type Tx } from "../../lib/db.ts";
import { audit } from "../../lib/audit.ts";
import { AppError, forbidden } from "../../lib/errors.ts";
import { can, canMoveRestaurant, hasAnyScope, type Permission, type Target } from "../../lib/rbac/permissions.ts";
import { regionWhere, restaurantWhere } from "../../lib/rbac/scope.ts";
import type { AuthContext, ClientMeta } from "../../lib/security/session.ts";
import { assertNotFrozen } from "../platform/freeze.ts";
import { LANGS } from "../../lib/i18n/config.ts";
import { isValidName, isValidRestaurantCode, isValidTimezone, normalizeName, validOpenDate } from "./validators.ts";

const need = (ctx: AuthContext, perm: Permission, target: Target) => {
  if (ctx.gate !== "ok") throw new AppError("session_incomplete", 403);
  if (!can(ctx.grants, perm, target)) throw forbidden();
};
const needView = (ctx: AuthContext) => {
  if (ctx.gate !== "ok") throw new AppError("session_incomplete", 403);
  if (!hasAnyScope(ctx.grants, "analytics:read") && !hasAnyScope(ctx.grants, "restaurant:manage")) throw forbidden();
};
/** PostgreSQL unique-violation (Prisma P2002) -> 409 with a stable code. */
async function unique<T>(fn: () => Promise<T>, code: string): Promise<T> {
  try { return await fn(); } catch (e) { if ((e as { code?: string })?.code === "P2002") throw new AppError(code, 409); throw e; }
}

const name = z.string().transform(normalizeName).refine(isValidName, "invalid_name");
const reason = z.string().trim().min(10).max(500);

export const regionInput = z.object({ countryId: z.string().min(8), name });
export const regionRename = z.object({ name });
export const restaurantInput = z.object({
  regionId: z.string().min(8), code: z.string().trim().toUpperCase(), name,
  address: z.string().trim().max(200).optional().or(z.literal("").transform(() => undefined)),
  openedAt: z.string().optional().transform((v) => (v ? new Date(v) : undefined)).refine((d) => !d || validOpenDate(d), "invalid_date"),
});
export const restaurantUpdate = z.object({
  name, address: z.string().trim().max(200).nullable().optional(), regionId: z.string().min(8).optional(),
  openedAt: z.string().nullable().optional().transform((v) => (v ? new Date(v) : v === null ? null : undefined)).refine((d) => !d || validOpenDate(d), "invalid_date"),
});
export const countrySettings = z.object({
  name, defaultLang: z.enum(LANGS), enabledLangs: z.array(z.enum(LANGS)).min(1), timezone: z.string().refine(isValidTimezone, "invalid_timezone"),
}).refine((v) => v.enabledLangs.includes(v.defaultLang), { message: "defaultLang must be enabled", path: ["defaultLang"] });

// ───────────── reads ─────────────
export async function getOrgTree(ctx: AuthContext) {
  needView(ctx);
  return withScope(ctx.scope, async (tx) => {
    const [countries, regions, restaurants] = await Promise.all([
      tx.country.findMany({ orderBy: { name: "asc" } }),
      tx.region.findMany({ where: regionWhere(ctx.grants), orderBy: { name: "asc" } }),
      tx.restaurant.findMany({ where: restaurantWhere(ctx.grants), orderBy: { name: "asc" }, select: { id: true, code: true, name: true, regionId: true, countryId: true, archivedAt: true } }),
    ]);
    const visible = ctx.scope.isGlobal ? countries : countries.filter((c) => regions.some((r) => r.countryId === c.id) || restaurants.some((r) => r.countryId === c.id));
    return visible.map((c) => ({
      id: c.id, code: c.code, name: c.name, archivedAt: c.archivedAt, frozenAt: c.frozenAt,
      regions: regions.filter((r) => r.countryId === c.id).map((r) => ({ id: r.id, name: r.name, archivedAt: r.archivedAt, restaurants: restaurants.filter((x) => x.regionId === r.id) })),
    }));
  });
}

export async function getCountryDetail(ctx: AuthContext, id: string) {
  needView(ctx);
  return withScope(ctx.scope, async (tx) => {
    const country = await tx.country.findUnique({ where: { id } });
    if (!country) throw new AppError("not_found", 404); // RLS hides foreign countries -> indistinguishable from "does not exist"
    const [regions, restaurants] = await Promise.all([
      tx.region.findMany({ where: { AND: [{ countryId: id }, regionWhere(ctx.grants)] }, orderBy: { name: "asc" }, include: { _count: { select: { restaurants: { where: { archivedAt: null } } } } } }),
      tx.restaurant.findMany({ where: { AND: [{ countryId: id }, restaurantWhere(ctx.grants)] }, orderBy: { name: "asc" }, include: { region: { select: { name: true } }, _count: { select: { employments: { where: { endedAt: null } } } } } }),
    ]);
    if (!ctx.scope.isGlobal && regions.length === 0 && restaurants.length === 0) throw new AppError("not_found", 404);
    return { country, regions, restaurants };
  });
}

export async function getRestaurantDetail(ctx: AuthContext, id: string) {
  needView(ctx);
  return withScope(ctx.scope, async (tx) => {
    const r = await tx.restaurant.findFirst({
      where: { AND: [{ id }, restaurantWhere(ctx.grants)] },
      include: { region: true, country: true, _count: { select: { employments: { where: { endedAt: null } } } } },
    });
    if (!r) throw new AppError("not_found", 404);
    const [regions, history] = await Promise.all([
      tx.region.findMany({ where: { AND: [{ countryId: r.countryId, archivedAt: null }, regionWhere(ctx.grants)] }, orderBy: { name: "asc" } }),
      tx.auditLog.findMany({ where: { entityType: "Restaurant", entityId: id }, orderBy: { id: "desc" }, take: 20, include: { actor: { select: { username: true } } } }),
    ]);
    return { restaurant: r, regions, history: history.map((h) => ({ id: h.id.toString(), action: h.action, actor: h.actor?.username ?? null, createdAt: h.createdAt.toISOString() })) };
  });
}

// ───────────── country settings (Owner) ─────────────
export async function updateCountrySettings(ctx: AuthContext, id: string, raw: unknown, meta: ClientMeta) {
  need(ctx, "country:manage", { countryId: id });
  const input = countrySettings.parse(raw);
  return withScope(ctx.scope, async (tx) => {
    const before = await tx.country.findUnique({ where: { id } });
    if (!before) throw new AppError("not_found", 404);
    const after = await tx.country.update({ where: { id }, data: input });
    await audit(tx, { actorId: ctx.user.id, action: "country.update", entityType: "Country", entityId: id, countryId: id, ip: meta.ip, userAgent: meta.userAgent, before, after });
    return after;
  });
}

// ───────────── regions ─────────────
export async function createRegion(ctx: AuthContext, raw: unknown, meta: ClientMeta) {
  const input = regionInput.parse(raw);
  need(ctx, "region:manage", { countryId: input.countryId });
  await assertNotFrozen(ctx, input.countryId);
  return unique(() => withScope(ctx.scope, async (tx) => {
    const c = await tx.country.findUnique({ where: { id: input.countryId } });
    if (!c || c.archivedAt) throw new AppError("country_not_available", 404);
    const region = await tx.region.create({ data: { countryId: c.id, name: input.name } });
    await audit(tx, { actorId: ctx.user.id, action: "region.create", entityType: "Region", entityId: region.id, countryId: c.id, ip: meta.ip, userAgent: meta.userAgent, after: region });
    return region;
  }), "region_exists");
}

async function loadRegion(tx: Tx, id: string) {
  const r = await tx.region.findUnique({ where: { id } });
  if (!r) throw new AppError("not_found", 404);
  return r;
}

export async function renameRegion(ctx: AuthContext, id: string, raw: unknown, meta: ClientMeta) {
  const { name: newName } = regionRename.parse(raw);
  return unique(() => withScope(ctx.scope, async (tx) => {
    const before = await loadRegion(tx, id);
    need(ctx, "region:manage", { countryId: before.countryId });
    await assertNotFrozen(ctx, before.countryId);
    const after = await tx.region.update({ where: { id }, data: { name: newName } });
    await audit(tx, { actorId: ctx.user.id, action: "region.rename", entityType: "Region", entityId: id, countryId: before.countryId, ip: meta.ip, userAgent: meta.userAgent, before, after });
    return after;
  }), "region_exists");
}

export async function setRegionArchived(ctx: AuthContext, id: string, archive: boolean, why: string, meta: ClientMeta) {
  reason.parse(why);
  return withScope(ctx.scope, async (tx) => {
    const before = await loadRegion(tx, id);
    need(ctx, "region:manage", { countryId: before.countryId });
    await assertNotFrozen(ctx, before.countryId);
    if (archive) {
      if (before.archivedAt) throw new AppError("already_archived", 409);
      const active = await tx.restaurant.count({ where: { regionId: id, archivedAt: null } });
      if (active > 0) throw new AppError("region_has_active_restaurants", 409, { active });
    } else if (!before.archivedAt) throw new AppError("not_archived", 409);
    const after = await tx.region.update({ where: { id }, data: { archivedAt: archive ? new Date() : null } }); // history kept, never deleted
    await audit(tx, { actorId: ctx.user.id, action: archive ? "region.archive" : "region.restore", entityType: "Region", entityId: id, countryId: before.countryId, ip: meta.ip, userAgent: meta.userAgent, before, after, });
    return after;
  });
}

// ───────────── restaurants ─────────────
export async function createRestaurant(ctx: AuthContext, raw: unknown, meta: ClientMeta) {
  const input = restaurantInput.parse(raw);
  return unique(() => withScope(ctx.scope, async (tx) => {
    const region = await tx.region.findUnique({ where: { id: input.regionId }, include: { country: true } });
    if (!region) throw new AppError("not_found", 404);
    need(ctx, "restaurant:manage", { countryId: region.countryId, regionId: region.id });
    await assertNotFrozen(ctx, region.countryId);
    if (region.archivedAt || region.country.archivedAt) throw new AppError("region_not_available", 409);
    if (!isValidRestaurantCode(input.code, region.country.code)) throw new AppError("invalid_restaurant_code", 422, { expected: `${region.country.code}-XXXX` });
    const restaurant = await tx.restaurant.create({ data: { countryId: region.countryId, regionId: region.id, code: input.code, name: input.name, address: input.address ?? null, openedAt: input.openedAt ?? null } });
    await audit(tx, { actorId: ctx.user.id, action: "restaurant.create", entityType: "Restaurant", entityId: restaurant.id, countryId: region.countryId, restaurantId: restaurant.id, ip: meta.ip, userAgent: meta.userAgent, after: restaurant });
    return restaurant;
  }), "restaurant_code_exists");
}

export async function updateRestaurant(ctx: AuthContext, id: string, raw: unknown, meta: ClientMeta) {
  const input = restaurantUpdate.parse(raw);
  return withScope(ctx.scope, async (tx) => {
    const before = await tx.restaurant.findFirst({ where: { AND: [{ id }, restaurantWhere(ctx.grants)] } });
    if (!before) throw new AppError("not_found", 404);
    need(ctx, "restaurant:manage", { countryId: before.countryId, regionId: before.regionId, restaurantId: id });
    await assertNotFrozen(ctx, before.countryId);
    if (before.archivedAt) throw new AppError("restaurant_archived", 409);
    let regionId = before.regionId;
    if (input.regionId && input.regionId !== before.regionId) {
      const to = await tx.region.findUnique({ where: { id: input.regionId } });
      if (!to || to.archivedAt) throw new AppError("region_not_available", 409);
      if (!canMoveRestaurant(ctx.grants, { countryId: before.countryId, regionId: before.regionId }, { countryId: to.countryId, regionId: to.id })) throw forbidden();
      regionId = to.id;
    }
    const after = await tx.restaurant.update({ where: { id }, data: { name: input.name, regionId, ...(input.address !== undefined ? { address: input.address } : {}), ...(input.openedAt !== undefined ? { openedAt: input.openedAt } : {}) } });
    await audit(tx, { actorId: ctx.user.id, action: regionId !== before.regionId ? "restaurant.move" : "restaurant.update", entityType: "Restaurant", entityId: id, countryId: before.countryId, restaurantId: id, ip: meta.ip, userAgent: meta.userAgent, before, after });
    return after;
  });
}

export async function setRestaurantArchived(ctx: AuthContext, id: string, archive: boolean, why: string, meta: ClientMeta) {
  reason.parse(why);
  return withScope(ctx.scope, async (tx) => {
    const before = await tx.restaurant.findFirst({ where: { AND: [{ id }, restaurantWhere(ctx.grants)] }, include: { region: true } });
    if (!before) throw new AppError("not_found", 404);
    need(ctx, "restaurant:manage", { countryId: before.countryId, regionId: before.regionId, restaurantId: id });
    await assertNotFrozen(ctx, before.countryId);
    if (archive) {
      if (before.archivedAt) throw new AppError("already_archived", 409);
      // Employees must be transferred or terminated first -> their training history is never orphaned.
      const staff = await tx.employment.count({ where: { restaurantId: id, endedAt: null } });
      if (staff > 0) throw new AppError("restaurant_has_active_staff", 409, { staff });
    } else {
      if (!before.archivedAt) throw new AppError("not_archived", 409);
      if (before.region.archivedAt) throw new AppError("region_not_available", 409);
    }
    const { region: _r, ...beforeRow } = before; void _r;
    const after = await tx.restaurant.update({ where: { id }, data: { archivedAt: archive ? new Date() : null } });
    await audit(tx, { actorId: ctx.user.id, action: archive ? "restaurant.archive" : "restaurant.restore", entityType: "Restaurant", entityId: id, countryId: before.countryId, restaurantId: id, ip: meta.ip, userAgent: meta.userAgent, before: beforeRow, after });
    return after;
  });
}
