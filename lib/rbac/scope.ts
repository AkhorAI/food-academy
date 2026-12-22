import type { Grant } from "./permissions.ts";

export interface ScopeCtx { isGlobal: boolean; countryIds: string[] }

/** Translate a user's grants into the PostgreSQL RLS context (country boundary). */
export function scopeFromGrants(grants: Grant[]): ScopeCtx {
  const isGlobal = grants.some((g) => g.scopeType === "GLOBAL");
  const ids = new Set<string>();
  for (const g of grants) if (g.countryId) ids.add(g.countryId);
  const countryIds = [...ids].filter((id) => /^[A-Za-z0-9_-]{8,64}$/.test(id)); // ids only ever come from our DB; validate anyway
  return { isGlobal, countryIds };
}

export type Where = Record<string, unknown>;
const NONE: Where = { id: "__none__" }; // fail closed: matches nothing

/** Prisma `where` that limits Restaurant rows to what the grants allow (RLS adds the country boundary on top). */
export function restaurantWhere(grants: Grant[]): Where {
  if (grants.some((g) => g.scopeType === "GLOBAL")) return {};
  const ors: Where[] = [];
  for (const g of grants) {
    if (g.scopeType === "COUNTRY" && g.countryId) ors.push({ countryId: g.countryId });
    else if (g.scopeType === "REGION" && g.regionId) ors.push({ regionId: g.regionId });
    else if (g.scopeType === "RESTAURANT" && g.restaurantId) ors.push({ id: g.restaurantId });
  }
  return ors.length ? { OR: ors } : NONE;
}

/** Same for Region rows. A restaurant-scoped user sees only the region that contains their restaurant. */
export function regionWhere(grants: Grant[]): Where {
  if (grants.some((g) => g.scopeType === "GLOBAL")) return {};
  const ors: Where[] = [];
  for (const g of grants) {
    if (g.scopeType === "COUNTRY" && g.countryId) ors.push({ countryId: g.countryId });
    else if (g.scopeType === "REGION" && g.regionId) ors.push({ id: g.regionId });
    else if (g.scopeType === "RESTAURANT" && g.restaurantId) ors.push({ restaurants: { some: { id: g.restaurantId } } });
  }
  return ors.length ? { OR: ors } : NONE;
}

/** Which RoleAssignment rows an actor may see (RLS already applies the country boundary; this narrows to region/restaurant). */
export function roleAssignmentWhere(grants: Grant[]): Where {
  if (grants.some((g) => g.scopeType === "GLOBAL")) return {};
  const ors: Where[] = [];
  for (const g of grants) {
    if (g.scopeType === "COUNTRY" && g.countryId) ors.push({ countryId: g.countryId });
    else if (g.scopeType === "REGION" && g.regionId) ors.push({ regionId: g.regionId });
    else if (g.scopeType === "RESTAURANT" && g.restaurantId) ors.push({ restaurantId: g.restaurantId });
  }
  return ors.length ? { OR: ors } : { id: "__none__" };
}
