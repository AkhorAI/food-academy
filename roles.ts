// Role-assignment rules (pure, unit-tested). The single source of truth for "who may give / change / take away which role".
import { inScope, type Grant, type Role, type ScopeType, type Target } from "./permissions.ts";

export const ROLE_SCOPE: Record<Role, ScopeType> = {
  OWNER: "GLOBAL", COUNTRY_CEO: "COUNTRY", REGIONAL_DIRECTOR: "REGION",
  RESTAURANT_DIRECTOR: "RESTAURANT", SHIFT_MANAGER: "RESTAURANT", STAFF: "RESTAURANT",
  CONTENT_AUTHOR: "COUNTRY", CONTENT_REVIEWER: "COUNTRY", TRAINING_MANAGER: "COUNTRY", QUALITY_MANAGER: "COUNTRY", AUDITOR: "COUNTRY",
};

/** Roles tied to a restaurant employment (exactly one of these at a time per employee). */
export const RESTAURANT_ROLES: readonly Role[] = ["RESTAURANT_DIRECTOR", "SHIFT_MANAGER", "STAFF"];
/** Manager / functional roles that exist without a restaurant employment. */
export const MANAGER_ROLES: readonly Role[] = ["REGIONAL_DIRECTOR", "CONTENT_AUTHOR", "CONTENT_REVIEWER", "TRAINING_MANAGER", "QUALITY_MANAGER", "AUDITOR"];

/** actor role -> roles it may assign (always inside the actor's own scope). OWNER can never be granted through the application. */
export const GRANT_MATRIX: Record<Role, readonly Role[]> = {
  OWNER: ["COUNTRY_CEO", "REGIONAL_DIRECTOR", "RESTAURANT_DIRECTOR", "SHIFT_MANAGER", "STAFF", "CONTENT_AUTHOR", "CONTENT_REVIEWER", "TRAINING_MANAGER", "QUALITY_MANAGER", "AUDITOR"],
  COUNTRY_CEO: ["REGIONAL_DIRECTOR", "RESTAURANT_DIRECTOR", "SHIFT_MANAGER", "STAFF", "CONTENT_AUTHOR", "CONTENT_REVIEWER", "TRAINING_MANAGER", "QUALITY_MANAGER", "AUDITOR"],
  REGIONAL_DIRECTOR: ["RESTAURANT_DIRECTOR", "SHIFT_MANAGER", "STAFF"],
  RESTAURANT_DIRECTOR: ["SHIFT_MANAGER", "STAFF"],
  SHIFT_MANAGER: [], STAFF: [], CONTENT_AUTHOR: [], CONTENT_REVIEWER: [], TRAINING_MANAGER: [], QUALITY_MANAGER: [], AUDITOR: [],
};

export interface RoleTarget extends Target { countryId?: string | null; regionId?: string | null; restaurantId?: string | null }

/** Does the target carry the ids its role's scope needs? (A REGION role without a regionId is meaningless.) */
export function scopeComplete(role: Role, t: RoleTarget): boolean {
  switch (ROLE_SCOPE[role]) {
    case "GLOBAL": return true;
    case "COUNTRY": return !!t.countryId;
    case "REGION": return !!t.countryId && !!t.regionId;
    case "RESTAURANT": return !!t.countryId && !!t.regionId && !!t.restaurantId;
  }
}

export function canGrantRole(actor: Grant[], role: Role, target: RoleTarget): boolean {
  if (role === "OWNER" || !scopeComplete(role, target)) return false;
  return actor.some((g) => GRANT_MATRIX[g.role].includes(role) && inScope(g, target));
}

/** The grant as a (role, target) pair, with the ids the stored row carries. */
const targetOf = (g: Grant): RoleTarget => ({ countryId: g.countryId, regionId: g.regionId, restaurantId: g.restaurantId });

/**
 * May `actor` administer (suspend, transfer, terminate, reset 2FA, change roles of) a user who holds `targetGrants`?
 * Rule: the actor must be able to GRANT every role the target holds, at the scope it holds it -> strictly outranks them.
 * A user with no grants (e.g. an archived former employee) can be handled by anyone who holds a user-admin role.
 */
export function canManageUser(actor: Grant[], targetGrants: Grant[]): boolean {
  if (targetGrants.some((g) => g.role === "OWNER")) return false;
  if (targetGrants.length === 0) return actor.some((g) => GRANT_MATRIX[g.role].length > 0);
  return targetGrants.every((g) => canGrantRole(actor, g.role, targetOf(g)));
}

/** The roles an actor may offer in a "role" dropdown for a given target scope. */
export function grantableRoles(actor: Grant[], target: RoleTarget): Role[] {
  return (Object.keys(ROLE_SCOPE) as Role[]).filter((r) => canGrantRole(actor, r, target));
}

export const scopeKeyOf = (role: Role, t: RoleTarget): string => {
  const s = ROLE_SCOPE[role];
  const id = s === "RESTAURANT" ? t.restaurantId : s === "REGION" ? t.regionId : s === "COUNTRY" ? t.countryId : "*";
  return `${role}|${s}|${id ?? "*"}`;
};
