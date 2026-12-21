// Integration test for Stage 4 — needs PostgreSQL (DIRECT_URL = owner role, DATABASE_URL = academy_app) after migrate + db:harden.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

const run = !!process.env.DIRECT_URL && !!process.env.DATABASE_URL;
const opts = { skip: run ? false : "DB env not set" };

test("People: hierarchy, lifecycle, visibility, DB invariants", opts, async () => {
  const S = await import("../modules/people/people-service.ts");
  const { scopeFromGrants } = await import("../lib/rbac/scope.ts");
  const owner = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
  const app = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
  const tag = Date.now().toString(36).toUpperCase().slice(-4);
  const cc = `K${String.fromCharCode(65 + (parseInt(tag, 36) % 26))}`;
  const meta = { ip: "127.0.0.1", userAgent: "test" };
  const rej = (p: Promise<unknown>, code: string) => assert.rejects(p, (e: any) => e?.code === code, `expected ${code}`);
  const day = new Date().toISOString().slice(0, 10);
  try {
    const A = await owner.country.create({ data: { code: cc, name: `PA${tag}`, enabledLangs: ["en"] } });
    const r1 = await owner.region.create({ data: { countryId: A.id, name: `r1-${tag}` } });
    const r2 = await owner.region.create({ data: { countryId: A.id, name: `r2-${tag}` } });
    const x1 = await owner.restaurant.create({ data: { countryId: A.id, regionId: r1.id, code: `${cc}-A${tag}`, name: "X1" } });
    const x2 = await owner.restaurant.create({ data: { countryId: A.id, regionId: r2.id, code: `${cc}-B${tag}`, name: "X2" } });
    const cashier = await owner.position.upsert({ where: { code: "CASHIER" }, update: {}, create: { code: "CASHIER", nameEn: "Cashier" } });
    const fryer = await owner.position.upsert({ where: { code: "FRYER" }, update: {}, create: { code: "FRYER", nameEn: "Fryer", isKitchen: true } });

    const mkActor = async (name: string, role: any, scopeType: any, ids: Record<string, string | null>) => {
      const u = await owner.user.create({ data: { email: `${name}-${tag}@test.local`.toLowerCase(), fullName: name, passwordHash: "x" } });
      const key = `${role}|${scopeType}|${ids.restaurantId ?? ids.regionId ?? ids.countryId}`;
      await owner.roleAssignment.create({ data: { userId: u.id, role, scopeType, countryId: ids.countryId, regionId: ids.regionId, restaurantId: ids.restaurantId, scopeKey: key } });
      const grant = { role, scopeType, ...ids };
      return { u, ctx: { user: { id: u.id }, session: {}, grants: [grant], scope: scopeFromGrants([grant] as any), gate: "ok", csrf: "" } as any };
    };
    const ceo = await mkActor("ceo", "COUNTRY_CEO", "COUNTRY", { countryId: A.id, regionId: null, restaurantId: null });
    const rd = await mkActor("rd", "REGIONAL_DIRECTOR", "REGION", { countryId: A.id, regionId: r1.id, restaurantId: null });
    const rdir = await mkActor("rdir", "RESTAURANT_DIRECTOR", "RESTAURANT", { countryId: A.id, regionId: r1.id, restaurantId: x1.id });

    // auto-assignment of position programs (Stage 5 supplies real courses)
    const course = await owner.course.create({ data: { slug: `c-${tag}`, status: "PUBLISHED" } });
    await owner.programTemplate.create({ data: { positionId: cashier.id, courseId: course.id, dueInDays: 14 } });

    const staffInv = (email: string, rest = x1.id, role = "STAFF", pos = cashier.id) => ({ kind: "EMPLOYEE", email, fullName: "New Hire", restaurantId: rest, positionId: pos, role, hiredAt: day });
    const e1 = await S.inviteUser(rdir.ctx, staffInv(`e1-${tag}@test.local`), meta);
    assert.ok(e1.inviteToken && e1.programsAssigned === 1, "invite link + auto-assigned programme");
    assert.equal(await owner.assignment.count({ where: { userId: e1.userId, source: "POSITION_AUTO" } }), 1);
    await rej(S.inviteUser(rdir.ctx, staffInv(`e1-${tag}@test.local`), meta), "email_taken");
    await rej(S.inviteUser(rdir.ctx, staffInv(`x-${tag}@test.local`, x1.id, "RESTAURANT_DIRECTOR"), meta), "hierarchy_violation");
    await rej(S.inviteUser(rdir.ctx, staffInv(`y-${tag}@test.local`, x2.id), meta), "not_found");        // other region invisible
    await rej(S.inviteUser(rd.ctx, staffInv(`z-${tag}@test.local`, x2.id), meta), "not_found");
    const dir = await S.inviteUser(rd.ctx, staffInv(`dir-${tag}@test.local`, x1.id, "RESTAURANT_DIRECTOR"), meta);
    await rej(S.inviteUser(rd.ctx, { kind: "MANAGER", email: `aud-${tag}@test.local`, fullName: "Aud", role: "AUDITOR", countryId: A.id }, meta), "hierarchy_violation");
    const aud = await S.inviteUser(ceo.ctx, { kind: "MANAGER", email: `aud-${tag}@test.local`, fullName: "Aud", role: "AUDITOR", countryId: A.id }, meta);

    // visibility
    const e2 = await S.inviteUser(ceo.ctx, staffInv(`e2-${tag}@test.local`, x2.id, "STAFF", fryer.id), meta);
    await rej(S.getPerson(rdir.ctx, e2.userId), "not_found");
    const listR = await S.listPeople(rdir.ctx, {});
    assert.ok(listR.items.some((u: any) => u.id === e1.userId) && !listR.items.some((u: any) => u.id === e2.userId), "restaurant director sees only own restaurant");
    assert.ok(!listR.items.some((u: any) => u.email.startsWith("ceo-")), "does not see the CEO");
    const listC = await S.listPeople(ceo.ctx, { pageSize: 100 });
    assert.ok([e1.userId, e2.userId, aud.userId].every((id) => listC.items.some((u: any) => u.id === id)));
    assert.ok(!JSON.stringify(listC).includes("passwordHash"), "password hash never leaves the service");

    // administration rules
    await rej(S.setSuspended(rdir.ctx, rdir.u.id, { suspend: true, reason: "suspending myself now" }, meta), "self_modification");
    await rej(S.setSuspended(rdir.ctx, dir.userId, { suspend: true, reason: "peer should be refused" }, meta), "hierarchy_violation");
    await rej(S.setSuspended(rdir.ctx, aud.userId, { suspend: true, reason: "auditor is out of reach" }, meta), "not_found");
    const sess = await owner.session.create({ data: { userId: e1.userId, tokenHash: `h-${tag}`, expiresAt: new Date(Date.now() + 3600_000) } });
    await S.setSuspended(rdir.ctx, e1.userId, { suspend: true, reason: "investigation in progress" }, meta);
    assert.ok((await owner.session.findUnique({ where: { id: sess.id } }))!.revokedAt, "suspension ends sessions");
    await S.setSuspended(rdir.ctx, e1.userId, { suspend: false, reason: "investigation closed ok" }, meta);

    // roles: promote and demote inside the actor's limits
    await S.changeRole(rdir.ctx, e1.userId, { action: "SET_RESTAURANT_ROLE", role: "SHIFT_MANAGER" }, meta);
    assert.equal(await owner.roleAssignment.count({ where: { userId: e1.userId, revokedAt: null, role: "SHIFT_MANAGER" } }), 1);
    assert.equal(await owner.roleAssignment.count({ where: { userId: e1.userId, revokedAt: null, role: "STAFF" } }), 0, "exactly one restaurant role");
    await rej(S.changeRole(rdir.ctx, e1.userId, { action: "SET_RESTAURANT_ROLE", role: "RESTAURANT_DIRECTOR" }, meta), "hierarchy_violation");

    // position change + transfer (cross-region needs CEO)
    await S.changePosition(rdir.ctx, e1.userId, { positionId: fryer.id }, meta);
    await rej(S.changePosition(rdir.ctx, e1.userId, { positionId: fryer.id }, meta), "already_in_state");
    await rej(S.transferEmployee(rdir.ctx, e1.userId, { toRestaurantId: x2.id, reason: "needed in other region" }, meta), "not_found");
    await S.transferEmployee(ceo.ctx, e1.userId, { toRestaurantId: x2.id, reason: "needed in other region" }, meta);
    const actives = await owner.employment.findMany({ where: { userId: e1.userId, endedAt: null } });
    assert.equal(actives.length, 1); assert.equal(actives[0].restaurantId, x2.id);
    assert.equal(await owner.roleAssignment.count({ where: { userId: e1.userId, revokedAt: null, restaurantId: x2.id, role: "SHIFT_MANAGER" } }), 1, "role followed the person");
    assert.equal(await owner.roleAssignment.count({ where: { userId: e1.userId, revokedAt: null, restaurantId: x1.id } }), 0);
    await S.transferEmployee(ceo.ctx, e1.userId, { toRestaurantId: x1.id, reason: "moving back to first one" }, meta); // re-activates the revoked (userId, scopeKey) row

    // 2FA reset
    await owner.twoFactorSecret.create({ data: { userId: e1.userId, secretCipher: "v1.x.y.z", confirmedAt: new Date() } });
    await owner.recoveryCode.create({ data: { userId: e1.userId, codeHash: "h" } });
    await owner.user.update({ where: { id: e1.userId }, data: { twoFactorEnabled: true } });
    await S.resetMfa(rdir.ctx, e1.userId, { reason: "lost phone, identity checked" }, meta);
    assert.equal(await owner.twoFactorSecret.count({ where: { userId: e1.userId } }), 0);
    assert.equal((await owner.user.findUnique({ where: { id: e1.userId } }))!.twoFactorEnabled, false);

    // termination archives (no other role), logs out, keeps history; rehire
    const t = await S.terminateEmployee(rdir.ctx, e1.userId, { reason: "resigned, final working day" }, meta);
    assert.equal(t.archived, true);
    assert.equal((await owner.user.findUnique({ where: { id: e1.userId } }))!.status, "ARCHIVED");
    assert.ok((await owner.employment.count({ where: { userId: e1.userId } })) >= 3, "employment history preserved");
    const rh = await S.rehire(rdir.ctx, e1.userId, { restaurantId: x1.id, positionId: cashier.id, role: "STAFF", hiredAt: day }, meta);
    assert.ok(rh.inviteToken); assert.equal((await owner.user.findUnique({ where: { id: e1.userId } }))!.status, "ACTIVE");

    // DB-level invariants (independent of application code)
    await assert.rejects(owner.employment.create({ data: { userId: e1.userId, restaurantId: x2.id, countryId: A.id, positionId: cashier.id, hiredAt: new Date() } }), "second active employment must be impossible");
    await assert.rejects(owner.employment.create({ data: { userId: e2.userId, restaurantId: x1.id, countryId: "wrong-country-id", positionId: cashier.id, hiredAt: new Date(), endedAt: new Date() } }), "employment country must match restaurant");
    await assert.rejects(app.$executeRaw`INSERT INTO "RoleAssignment"("id","userId","role","scopeType","scopeKey") VALUES (${"o" + tag}, ${e2.userId}, 'OWNER', 'GLOBAL', ${"OWNER|GLOBAL|*" + tag})`, "runtime role can never create an OWNER");

    const chain = await owner.$queryRaw<{ audit_verify_chain: bigint | null }[]>`SELECT audit_verify_chain()`;
    assert.equal(chain[0].audit_verify_chain, null, "audit chain intact");
  } finally { await owner.$disconnect(); await app.$disconnect(); }
});
