import { test } from "node:test";
import assert from "node:assert/strict";
import { restaurantWhere, regionWhere } from "../lib/rbac/scope.ts";
import { can, hasAnyScope, canMoveRestaurant, type Grant } from "../lib/rbac/permissions.ts";
import { isValidName, isValidRestaurantCode, isValidTimezone, normalizeName, validOpenDate } from "../modules/org/validators.ts";

const owner: Grant[] = [{ role: "OWNER", scopeType: "GLOBAL" }];
const ceoA: Grant[] = [{ role: "COUNTRY_CEO", scopeType: "COUNTRY", countryId: "cA" }];
const rdR1: Grant[] = [{ role: "REGIONAL_DIRECTOR", scopeType: "REGION", countryId: "cA", regionId: "r1" }];
const rdirX: Grant[] = [{ role: "RESTAURANT_DIRECTOR", scopeType: "RESTAURANT", countryId: "cA", regionId: "r1", restaurantId: "x1" }];

test("row filters: global sees all, others are narrowed, nothing => fail closed", () => {
  assert.deepEqual(restaurantWhere(owner), {});
  assert.deepEqual(restaurantWhere(ceoA), { OR: [{ countryId: "cA" }] });
  assert.deepEqual(restaurantWhere(rdR1), { OR: [{ regionId: "r1" }] });
  assert.deepEqual(restaurantWhere(rdirX), { OR: [{ id: "x1" }] });
  assert.deepEqual(restaurantWhere([]), { id: "__none__" });
  assert.deepEqual(restaurantWhere([{ role: "STAFF", scopeType: "REGION", regionId: null }]), { id: "__none__" }, "grant without id never widens access");
  assert.deepEqual(regionWhere(rdR1), { OR: [{ id: "r1" }] });
  assert.deepEqual(regionWhere(rdirX), { OR: [{ restaurants: { some: { id: "x1" } } }] });
  assert.deepEqual(regionWhere([]), { id: "__none__" });
});

test("two grants combine with OR (user holding two roles)", () => {
  const w = restaurantWhere([...rdR1, { role: "AUDITOR", scopeType: "COUNTRY", countryId: "cB" }]) as { OR: unknown[] };
  assert.equal(w.OR.length, 2);
});

test("who may do what in org management", () => {
  assert.ok(can(ceoA, "region:manage", { countryId: "cA" }));
  assert.ok(!can(ceoA, "region:manage", { countryId: "cB" }), "CEO A cannot create regions in B");
  assert.ok(!can(rdR1, "region:manage", { countryId: "cA", regionId: "r1" }), "Regional Director cannot create regions");
  assert.ok(can(rdR1, "restaurant:manage", { countryId: "cA", regionId: "r1" }));
  assert.ok(!can(rdR1, "restaurant:manage", { countryId: "cA", regionId: "r2" }), "RD cannot touch another region");
  assert.ok(!can(rdirX, "restaurant:manage", { countryId: "cA", restaurantId: "x1" }), "Restaurant Director cannot create/archive restaurants");
  assert.ok(!can(ceoA, "country:manage", { countryId: "cA" }), "only Owner manages countries");
  assert.ok(hasAnyScope(rdR1, "restaurant:manage") && !hasAnyScope(rdirX, "region:manage"));
});

test("moving a restaurant needs rights on both regions and the same country", () => {
  assert.ok(canMoveRestaurant(ceoA, { countryId: "cA", regionId: "r1" }, { countryId: "cA", regionId: "r2" }));
  assert.ok(!canMoveRestaurant(rdR1, { countryId: "cA", regionId: "r1" }, { countryId: "cA", regionId: "r2" }), "RD only owns r1");
  assert.ok(!canMoveRestaurant(owner, { countryId: "cA", regionId: "r1" }, { countryId: "cB", regionId: "r9" }), "never across countries");
});

test("validators", () => {
  assert.ok(isValidRestaurantCode("UZ-TAS01", "UZ"));
  assert.ok(!isValidRestaurantCode("KR-SEL01", "UZ"), "prefix must match country");
  assert.ok(!isValidRestaurantCode("uz-tas01", "UZ") && !isValidRestaurantCode("UZ-", "UZ") && !isValidRestaurantCode("UZ-T", "UZ"));
  assert.equal(normalizeName("  Toshkent   Markaz  "), "Toshkent Markaz");
  assert.ok(isValidName("Chilonzor") && !isValidName("a") && !isValidName("<script>") && !isValidName("x".repeat(81)));
  assert.ok(isValidTimezone("Asia/Tashkent") && !isValidTimezone("Mars/Base"));
  assert.ok(validOpenDate(new Date("2024-05-01")) && !validOpenDate(new Date("1999-01-01")) && !validOpenDate(new Date("2099-01-01")) && !validOpenDate(new Date("x")));
});
