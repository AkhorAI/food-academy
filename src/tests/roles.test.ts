import { test } from "node:test";
import assert from "node:assert/strict";
import { canGrantRole, canManageUser, grantableRoles, scopeKeyOf, scopeComplete, GRANT_MATRIX, ROLE_SCOPE } from "../lib/rbac/roles.ts";
import { roleAssignmentWhere } from "../lib/rbac/scope.ts";
import type { Grant, Role } from "../lib/rbac/permissions.ts";

const owner: Grant[] = [{ role: "OWNER", scopeType: "GLOBAL" }];
const ceoA: Grant[] = [{ role: "COUNTRY_CEO", scopeType: "COUNTRY", countryId: "cA" }];
const rd1: Grant[] = [{ role: "REGIONAL_DIRECTOR", scopeType: "REGION", countryId: "cA", regionId: "r1" }];
const rdir1: Grant[] = [{ role: "RESTAURANT_DIRECTOR", scopeType: "RESTAURANT", countryId: "cA", regionId: "r1", restaurantId: "x1" }];
const sm1: Grant[] = [{ role: "SHIFT_MANAGER", scopeType: "RESTAURANT", countryId: "cA", regionId: "r1", restaurantId: "x1" }];
const x1 = { countryId: "cA", regionId: "r1", restaurantId: "x1" };
const x2 = { countryId: "cA", regionId: "r2", restaurantId: "x2" };
const xB = { countryId: "cB", regionId: "rB", restaurantId: "xB" };

test("nobody can ever grant OWNER through the application, not even the Owner", () => {
  for (const a of [owner, ceoA, rd1, rdir1]) assert.ok(!canGrantRole(a, "OWNER", {}));
  assert.ok(!(Object.values(GRANT_MATRIX).flat() as Role[]).includes("OWNER"));
});

test("no privilege escalation: nobody grants a role at or above their own level", () => {
  assert.ok(!canGrantRole(ceoA, "COUNTRY_CEO", { countryId: "cA" }), "CEO cannot mint another CEO");
  assert.ok(canGrantRole(owner, "COUNTRY_CEO", { countryId: "cA" }));
  assert.ok(!canGrantRole(rd1, "REGIONAL_DIRECTOR", { countryId: "cA", regionId: "r1" }));
  assert.ok(!canGrantRole(rdir1, "RESTAURANT_DIRECTOR", x1));
  assert.ok(!canGrantRole(sm1, "STAFF", x1), "shift manager grants nothing");
  assert.ok(!canGrantRole(rdir1, "REGIONAL_DIRECTOR", { countryId: "cA", regionId: "r1" }));
});

test("granting stays inside the actor's scope", () => {
  assert.ok(canGrantRole(ceoA, "STAFF", x1) && canGrantRole(ceoA, "STAFF", x2));
  assert.ok(!canGrantRole(ceoA, "STAFF", xB), "CEO A cannot staff country B");
  assert.ok(canGrantRole(rd1, "SHIFT_MANAGER", x1));
  assert.ok(!canGrantRole(rd1, "SHIFT_MANAGER", x2), "RD of r1 cannot staff r2");
  assert.ok(canGrantRole(rdir1, "STAFF", x1));
  assert.ok(!canGrantRole(rdir1, "STAFF", { ...x1, restaurantId: "x9" }), "restaurant director limited to own restaurant");
});

test("functional roles: only Owner/CEO, at country level", () => {
  for (const r of ["CONTENT_AUTHOR", "CONTENT_REVIEWER", "TRAINING_MANAGER", "QUALITY_MANAGER", "AUDITOR"] as Role[]) {
    assert.ok(canGrantRole(ceoA, r, { countryId: "cA" }), r);
    assert.ok(!canGrantRole(ceoA, r, { countryId: "cB" }), r + " other country");
    assert.ok(!canGrantRole(rd1, r, { countryId: "cA" }), r + " RD");
  }
});

test("incomplete scope ids are rejected", () => {
  assert.ok(!scopeComplete("STAFF", { countryId: "cA", regionId: "r1" }));
  assert.ok(!canGrantRole(ceoA, "STAFF", { countryId: "cA" }));
  assert.ok(!canGrantRole(ceoA, "REGIONAL_DIRECTOR", { countryId: "cA" }));
  assert.ok(scopeComplete("COUNTRY_CEO", { countryId: "c" }) && scopeComplete("OWNER", {}));
});

test("grantable role list for dropdowns", () => {
  assert.deepEqual(grantableRoles(rdir1, x1).sort(), ["SHIFT_MANAGER", "STAFF"]);
  assert.deepEqual(grantableRoles(rdir1, xB), []);
  assert.deepEqual(grantableRoles(sm1, x1), []);
  assert.ok(grantableRoles(ceoA, x1).includes("RESTAURANT_DIRECTOR") && !grantableRoles(ceoA, x1).includes("COUNTRY_CEO"));
});

test("managing an existing user: must outrank everything they hold, everywhere they hold it", () => {
  assert.ok(canManageUser(rdir1, [{ role: "STAFF", scopeType: "RESTAURANT", ...x1 }]));
  assert.ok(!canManageUser(rdir1, [{ role: "SHIFT_MANAGER", scopeType: "RESTAURANT", ...xB }]), "other country");
  assert.ok(!canManageUser(rdir1, [{ role: "RESTAURANT_DIRECTOR", scopeType: "RESTAURANT", ...x1 }]), "peer");
  assert.ok(!canManageUser(sm1, [{ role: "STAFF", scopeType: "RESTAURANT", ...x1 }]), "shift manager administers nobody");
  assert.ok(canManageUser(ceoA, [{ role: "REGIONAL_DIRECTOR", scopeType: "REGION", countryId: "cA", regionId: "r1" }]));
  assert.ok(!canManageUser(rd1, [{ role: "REGIONAL_DIRECTOR", scopeType: "REGION", countryId: "cA", regionId: "r1" }]));
  assert.ok(!canManageUser(owner, [{ role: "OWNER", scopeType: "GLOBAL" }]), "owners are not manageable via UI");
  // hidden extra grant outside the actor's reach blocks management (e.g. staff who is also a country auditor)
  assert.ok(!canManageUser(rdir1, [{ role: "STAFF", scopeType: "RESTAURANT", ...x1 }, { role: "AUDITOR", scopeType: "COUNTRY", countryId: "cA" }]));
  assert.ok(canManageUser(rdir1, []), "archived user without grants is handled by user-admin roles");
  assert.ok(!canManageUser(sm1, []));
});

test("scope keys are stable and unique per scope", () => {
  assert.equal(scopeKeyOf("STAFF", x1), "STAFF|RESTAURANT|x1");
  assert.equal(scopeKeyOf("REGIONAL_DIRECTOR", { countryId: "cA", regionId: "r1" }), "REGIONAL_DIRECTOR|REGION|r1");
  assert.equal(scopeKeyOf("AUDITOR", { countryId: "cA" }), "AUDITOR|COUNTRY|cA");
  assert.equal(scopeKeyOf("OWNER", {}), "OWNER|GLOBAL|*");
  for (const r of Object.keys(ROLE_SCOPE) as Role[]) assert.ok(ROLE_SCOPE[r]);
});

test("role-assignment visibility filter", () => {
  assert.deepEqual(roleAssignmentWhere(owner), {});
  assert.deepEqual(roleAssignmentWhere(ceoA), { OR: [{ countryId: "cA" }] });
  assert.deepEqual(roleAssignmentWhere(rdir1), { OR: [{ restaurantId: "x1" }] });
  assert.deepEqual(roleAssignmentWhere([]), { id: "__none__" });
});
