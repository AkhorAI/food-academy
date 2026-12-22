// Integration test — needs a real PostgreSQL prepared with: prisma migrate + `npm run db:harden`.
// Skipped automatically when DIRECT_URL / DATABASE_URL are not set.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

const run = !!process.env.DIRECT_URL && !!process.env.DATABASE_URL;
const opts = { skip: run ? false : "DB env not set (needs DIRECT_URL = owner, DATABASE_URL = academy_app)" };

async function scoped<T>(app: PrismaClient, isGlobal: boolean, ids: string[], fn: (tx: any) => Promise<T>): Promise<T> {
  return app.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.is_global', ${isGlobal ? "on" : "off"}, true), set_config('app.country_ids', ${ids.join(",")}, true)`;
    return fn(tx);
  });
}

test("RLS: country A cannot see or write country B; no scope => no rows", opts, async () => {
  const owner = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
  const app = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
  const tag = Date.now().toString(36);
  try {
    const A = await owner.country.create({ data: { code: "ZA", name: `A-${tag}`, enabledLangs: ["en"] } }).catch(() => owner.country.create({ data: { code: "ZB", name: `A-${tag}`, enabledLangs: ["en"] } }));
    const B = await owner.country.create({ data: { code: `Y${tag.slice(-1).toUpperCase()}`, name: `B-${tag}`, enabledLangs: ["en"] } });
    const regA = await owner.region.create({ data: { countryId: A.id, name: `rA-${tag}` } });
    const regB = await owner.region.create({ data: { countryId: B.id, name: `rB-${tag}` } });
    await owner.restaurant.create({ data: { countryId: A.id, regionId: regA.id, code: `RA-${tag}`, name: "A" } });
    await owner.restaurant.create({ data: { countryId: B.id, regionId: regB.id, code: `RB-${tag}`, name: "B" } });

    const seenByA = await scoped<any[]>(app, false, [A.id], (tx) => tx.restaurant.findMany({ where: { code: { in: [`RA-${tag}`, `RB-${tag}`] } } }));
    assert.deepEqual(seenByA.map((r: any) => r.code), [`RA-${tag}`], "CEO of A must see only A");
    const none = await scoped<any[]>(app, false, [], (tx) => tx.restaurant.findMany({ where: { code: { in: [`RA-${tag}`, `RB-${tag}`] } } }));
    assert.equal(none.length, 0, "fail closed without scope");
    const all = await scoped<any[]>(app, true, [], (tx) => tx.restaurant.findMany({ where: { code: { in: [`RA-${tag}`, `RB-${tag}`] } } }));
    assert.equal(all.length, 2, "global scope sees both");
    await assert.rejects(scoped(app, false, [A.id], (tx) => tx.restaurant.create({ data: { countryId: B.id, regionId: regB.id, code: `X-${tag}`, name: "evil" } })), "write into B must be rejected by WITH CHECK");
  } finally { await owner.$disconnect(); await app.$disconnect(); }
});

test("AuditLog: append-only for the app role + tamper detection", opts, async () => {
  const owner = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
  const app = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
  try {
    await app.$queryRaw`SELECT audit_append(${null}, ${"test.event"}, ${"Test"}, ${"1"}, ${null}, ${null}, ${null}, ${null}, ${null}::jsonb, ${'{"a":1}'}::jsonb)`;
    await assert.rejects(app.$executeRaw`UPDATE "AuditLog" SET "action" = 'forged'`, "UPDATE must be denied");
    await assert.rejects(app.$executeRaw`DELETE FROM "AuditLog"`, "DELETE must be denied");
    await assert.rejects(app.$executeRaw`INSERT INTO "AuditLog"("action","entityType","hash") VALUES ('x','y','z')`, "direct INSERT must be denied");
    const ok = await app.$queryRaw<{ audit_verify_chain: bigint | null }[]>`SELECT audit_verify_chain()`;
    assert.equal(ok[0].audit_verify_chain, null, "intact chain");
    const last = await owner.$queryRaw<{ id: bigint }[]>`SELECT max(id) AS id FROM "AuditLog"`;
    await owner.$executeRaw`UPDATE "AuditLog" SET "action" = 'tampered' WHERE id = ${last[0].id}`; // owner can, but it is detected
    const bad = await app.$queryRaw<{ audit_verify_chain: bigint | null }[]>`SELECT audit_verify_chain()`;
    assert.equal(bad[0].audit_verify_chain?.toString(), last[0].id.toString(), "tampering detected at the modified record");
    await owner.$executeRaw`UPDATE "AuditLog" SET "action" = 'test.event' WHERE id = ${last[0].id}`;
  } finally { await owner.$disconnect(); await app.$disconnect(); }
});
