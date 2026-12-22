// Scope-based RBAC. A permission is granted only if the user holds a role that has it
// AND the target entity lies inside that role's scope (GLOBAL > COUNTRY > REGION > RESTAURANT).
export type ScopeType = "GLOBAL" | "COUNTRY" | "REGION" | "RESTAURANT";
export type Role =
  | "OWNER" | "COUNTRY_CEO" | "REGIONAL_DIRECTOR" | "RESTAURANT_DIRECTOR" | "SHIFT_MANAGER" | "STAFF"
  | "CONTENT_AUTHOR" | "CONTENT_REVIEWER" | "TRAINING_MANAGER" | "QUALITY_MANAGER" | "AUDITOR";

export const PERMISSIONS = [
  "country:manage", "region:manage", "restaurant:manage", "user:manage", "role:grant",
  "system:freeze", "audit-log:read", "backup:manage", "analytics:read",
  "content:write", "content:review", "content:publish", "course:assign",
  "quiz:take", "quiz:manage", "practical:assess", "practical:approve",
  "standard:write", "standard:approve", "inspection:perform", "inspection:read", "corrective:manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL: Permission[] = [...PERMISSIONS];
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  OWNER: ALL,
  COUNTRY_CEO: ["region:manage", "restaurant:manage", "user:manage", "role:grant", "analytics:read", "course:assign",
    "audit-log:read", "inspection:read", "standard:approve", "corrective:manage", "content:publish"],
  REGIONAL_DIRECTOR: ["restaurant:manage", "user:manage", "analytics:read", "course:assign", "inspection:read", "corrective:manage"],
  RESTAURANT_DIRECTOR: ["user:manage", "analytics:read", "course:assign", "practical:approve", "inspection:read", "corrective:manage", "quiz:take"],
  SHIFT_MANAGER: ["practical:assess", "inspection:perform", "inspection:read", "quiz:take", "analytics:read"],
  STAFF: ["quiz:take"],
  CONTENT_AUTHOR: ["content:write", "standard:write", "quiz:manage"],
  CONTENT_REVIEWER: ["content:review", "content:publish", "standard:approve"],
  TRAINING_MANAGER: ["course:assign", "quiz:manage", "practical:assess", "analytics:read", "content:write"],
  QUALITY_MANAGER: ["standard:write", "standard:approve", "inspection:read", "corrective:manage", "analytics:read"],
  AUDITOR: ["inspection:perform", "inspection:read", "audit-log:read", "analytics:read"],
};

export interface Grant { role: Role; scopeType: ScopeType; countryId?: string | null; regionId?: string | null; restaurantId?: string | null }
export interface Target { countryId?: string | null; regionId?: string | null; restaurantId?: string | null }

export function inScope(g: Grant, t: Target): boolean {
  switch (g.scopeType) {
    case "GLOBAL": return true;
    case "COUNTRY": return !!g.countryId && g.countryId === t.countryId;
    case "REGION": return !!g.regionId && g.regionId === t.regionId;
    case "RESTAURANT": return !!g.restaurantId && g.restaurantId === t.restaurantId;
  }
}

/** Default-deny. Every server action / route handler MUST call this before touching data. */
export function can(grants: Grant[], perm: Permission, target: Target): boolean {
  return grants.some((g) => ROLE_PERMISSIONS[g.role].includes(perm) && inScope(g, target));
}

/** "Does the user hold this permission in ANY scope?" — used for list screens; the DATA is then narrowed by restaurantWhere/regionWhere + RLS. */
export function hasAnyScope(grants: Grant[], perm: Permission): boolean {
  return grants.some((g) => ROLE_PERMISSIONS[g.role].includes(perm));
}

/** Moving a restaurant between regions needs the permission on BOTH sides and must stay inside one country. */
export function canMoveRestaurant(grants: Grant[], from: Target, to: Target): boolean {
  return !!from.countryId && from.countryId === to.countryId && can(grants, "restaurant:manage", from) && can(grants, "restaurant:manage", to);
}
