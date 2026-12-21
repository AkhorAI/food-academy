// Integration test for Stage 3 — real PostgreSQL required (DIRECT_URL = owner role, DATABASE_URL = academy_app).
// Calls the real services with synthetic AuthContext objects; skipped automatically without a database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

const run = !!process.env.DIRECT_URL && !!process.env.DATABASE_URL;
const opts = { skip: run ? false : "DB env not set" };

test("Org management: permissions, isolation, invariants, audit", opts, async () => {
  const { createRegion, createRestaurant, setRegionArchived, setRestaurantArchived, getCountryDetail, updateRestaurant } = await import("../modules/org/org-service.ts");
  const { scopeFromGrants } = await import("../lib/rbac/scope.ts");
  const owner = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
  const tag = Date.now().toString(36).toUpperCase().slice(-4);
  const letter = (i: number) => String.fromCharCode(65 + (parseInt(tag, 36) + i) % 26);
  const codeA = `Q${letter(0)}`, codeB = `Q${letter(1)}` === codeA ? `W${letter(2)}` : `Q${letter(1)}`;
  const meta = { ip: "127.0.0.1", userAgent: "test" };
  const rej = async (p: Promise<unknown>, code: string) => assert.rejects(p, (e: any) => e?.code === code, `expected ${code}`);
  try {
    const A = await owner.country.create({ data: { code: codeA, name: `A${tag}`, enabledLangs: ["en"] } });
    const B = await owner.country.create({ data: { code: codeB, name: `B${tag}`, enabledLangs: ["en"] } });
    const u = await owner.user.create({ data: { email: `ceo-${tag}@test.local`, fullName: "Test CEO", passwordHash: "x" } });
    const mk = (grants: any[]) => ({ user: { id: u.id }, session: {}, grants, scope: scopeFromGrants(grants), gate: "ok", csrf: "" }) as any;
    const ceoA = mk([{ role: "COUNTRY_CEO", scopeType: "COUNTRY", countryId: A.id }]);

    const r1 = await createRegion(ceoA, { countryId: A.id, name: "Region  One" }, meta);
    assert.equal(r1.name, "Region One", "whitespace normalised");
    await rej(createRegion(ceoA, { countryId: A.id, name: "Region One" }, meta), "region_exists");
    await rej(createRegion(ceoA, { countryId: B.id, name: "Evil" }, meta), "forbidden");
    const r2 = await createRegion(ceoA, { countryId: A.id, name: "Region Two" }, meta);

    await rej(createRestaurant(ceoA, { regionId: r1.id, code: `${codeB}-X1`, name: "Bad prefix" }, meta), "invalid_restaurant_code");
    const rest = await createRestaurant(ceoA, { regionId: r1.id, code: `${codeA}-T${tag}`, name: "Main" }, meta);
    await rej(createRestaurant(ceoA, { regionId: r1.id, code: `${codeA}-T${tag}`, name: "Dup" }, meta), "restaurant_code_exists");

    const rdR1 = mk([{ role: "REGIONAL_DIRECTOR", scopeType: "REGION", countryId: A.id, regionId: r1.id }]);
    await rej(createRestaurant(rdR1, { regionId: r2.id, code: `${codeA}-Z${tag}`, name: "Other region" }, meta), "forbidden");
    await rej(updateRestaurant(rdR1, rest.id, { name: "Main", regionId: r2.id }, meta), "forbidden");   // cannot move into a region it does not own
    await rej(createRegion(rdR1, { countryId: A.id, name: "RD cannot" }, meta), "forbidden");

    const ceoB = mk([{ role: "COUNTRY_CEO", scopeType: "COUNTRY", countryId: B.id }]);
    await rej(getCountryDetail(ceoB, A.id), "not_found");                       // RLS: foreign country is invisible
    await rej(updateRestaurant(ceoB, rest.id, { name: "hijack" }, meta), "not_found");

    await rej(setRegionArchived(ceoA, r1.id, true, "closing region for test", meta), "region_has_active_restaurants");
    const pos = await owner.position.upsert({ where: { code: "CASHIER" }, update: {}, create: { code: "CASHIER", nameEn: "Cashier" } });
    const emp = await owner.employment.create({ data: { userId: u.id, restaurantId: rest.id, countryId: A.id, positionId: pos.id, hiredAt: new Date() } });
    await rej(setRestaurantArchived(ceoA, rest.id, true, "closing restaurant for test", meta), "restaurant_has_active_staff");
    await owner.employment.update({ where: { id: emp.id }, data: { endedAt: new Date() } });
    assert.ok((await setRestaurantArchived(ceoA, rest.id, true, "closing restaurant for test", meta)).archivedAt);
    assert.ok((await setRegionArchived(ceoA, r1.id, true, "closing region for test", meta)).archivedAt);
    await rej(setRestaurantArchived(ceoA, rest.id, false, "restoring while region archived", meta), "region_not_available");
    assert.ok(!(await setRegionArchived(ceoA, r1.id, false, "reopening region for test", meta)).archivedAt);
    assert.ok(!(await setRestaurantArchived(ceoA, rest.id, false, "restoring restaurant for test", meta)).archivedAt);

    await owner.country.update({ where: { id: A.id }, data: { frozenAt: new Date() } });
    await rej(createRegion(ceoA, { countryId: A.id, name: "During freeze" }, meta), "country_frozen");

    const logs = await owner.auditLog.findMany({ where: { countryId: A.id }, orderBy: { id: "asc" } });
    const actions = logs.map((l) => l.action);
    for (const a of ["region.create", "restaurant.create", "restaurant.archive", "region.archive", "region.restore", "restaurant.restore"]) assert.ok(actions.includes(a), `audit missing ${a}`);
    const chain = await owner.$queryRaw<{ audit_verify_chain: bigint | null }[]>`SELECT audit_verify_chain()`;
    assert.equal(chain[0].audit_verify_chain, null, "audit chain intact after all operations");
  } finally { await owner.$disconnect(); }
});
