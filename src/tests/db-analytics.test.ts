// Integration test for Stage 9 — needs PostgreSQL (DIRECT_URL = owner role, DATABASE_URL = academy_app) after migrate + db:harden.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

const run = !!process.env.DIRECT_URL && !!process.env.DATABASE_URL;
const opts = { skip: run ? false : "DB env not set" };

test("Analytics + reminders: scope, no fake numbers, idempotent reminders, CSV safety", opts, async () => {
  const S = await import("../modules/analytics/analytics-service.ts");
  const Rm = await import("../modules/analytics/reminders.ts");
  const { scopeFromGrants } = await import("../lib/rbac/scope.ts");
  const owner = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
  const tag = Date.now().toString(36).toUpperCase().slice(-4);
  const cc = `N${String.fromCharCode(65 + (parseInt(tag, 36) % 26))}`;
  const cc2 = `${cc[0]}${String.fromCharCode(65 + ((cc.charCodeAt(1) - 64) % 26))}`;
  const rej = (p: Promise<unknown>, code: string) => assert.rejects(p, (e: any) => e?.code === code, `expected ${code}`);
  const mk = async (name: string, role: any, scopeType: any, ids: Record<string, string | null>) => {
    const u = await owner.user.create({ data: { email: `${name}-${tag}@test.local`.toLowerCase(), fullName: name, passwordHash: "x", preferredLang: "en" } });
    await owner.roleAssignment.create({ data: { userId: u.id, role, scopeType, countryId: ids.countryId, regionId: ids.regionId, restaurantId: ids.restaurantId, scopeKey: `${role}|${scopeType}|${ids.restaurantId ?? ids.countryId ?? "g"}` } });
    const grant = { role, scopeType, ...ids };
    return { u, ctx: { user: { id: u.id, preferredLang: "en" }, session: {}, grants: [grant], scope: scopeFromGrants([grant] as any), gate: "ok", csrf: "" } as any };
  };
  try {
    const A = await owner.country.create({ data: { code: cc, name: `NA${tag}`, enabledLangs: ["en"] } });
    const B = await owner.country.create({ data: { code: cc2, name: `NB${tag}`, enabledLangs: ["en"] } });
    const r = await owner.region.create({ data: { countryId: A.id, name: `r-${tag}` } });
    const x = await owner.restaurant.create({ data: { countryId: A.id, regionId: r.id, code: `${cc}-N${tag}`, name: "=cmd|' /C calc'!A0" } });
    const pos = await owner.position.upsert({ where: { code: "CASHIER" }, update: {}, create: { code: "CASHIER", nameEn: "Cashier" } });
    const R = { countryId: A.id, regionId: r.id, restaurantId: x.id };
    const director = await mk("ndirector", "RESTAURANT_DIRECTOR", "RESTAURANT", R);
    const staff = await mk("nstaff", "STAFF", "RESTAURANT", R);
    const staff2 = await mk("nstaff2", "STAFF", "RESTAURANT", R);
    const foreign = await mk("nforeign", "COUNTRY_CEO", "COUNTRY", { countryId: B.id, regionId: null, restaurantId: null });
    for (const u of [director, staff, staff2]) await owner.employment.create({ data: { userId: u.u.id, restaurantId: x.id, countryId: A.id, positionId: pos.id, hiredAt: new Date() } });

    // before any data: figures are null (not 0 %), nothing is ranked
    const empty = await S.restaurantMetrics(director.ctx, {});
    assert.equal(empty.rows.length, 1); assert.equal(empty.rows[0].training.completionPct, null); assert.equal(empty.rows[0].rankTraining, null);

    const course = await owner.course.create({ data: { slug: `nc-${tag.toLowerCase()}`, countryId: A.id, status: "PUBLISHED" } });
    const day = 86400000;
    await owner.assignment.create({ data: { userId: staff.u.id, courseId: course.id, source: "MANUAL", dueAt: new Date(Date.now() - 2 * day) } });          // overdue
    await owner.assignment.create({ data: { userId: staff2.u.id, courseId: course.id, source: "MANUAL", status: "COMPLETED", completedAt: new Date() } }); // done
    await owner.certificate.create({ data: { number: `MT-${cc}-T-${tag}`, userId: staff2.u.id, courseId: course.id, expiresAt: new Date(Date.now() + 10 * day) } }); // expiring

    const m = await S.restaurantMetrics(director.ctx, {});
    const row = m.rows[0];
    assert.equal(row.training.assigned, 2); assert.equal(row.training.completed, 1); assert.equal(row.training.completionPct, 50); assert.equal(row.training.overdue, 1);
    assert.equal(row.certificates.expiring, 1);
    assert.equal(row.rankTraining, null); // only 2 assignments < minimum sample
    assert.equal((await S.restaurantMetrics(staff.ctx, {})).rows.length, 0);   // no analytics:read
    assert.equal((await S.restaurantMetrics(foreign.ctx, {})).rows.length, 0); // other country
    assert.equal((await S.attentionList(director.ctx)).some((a: any) => a.userId === staff.u.id && a.kind === "OVERDUE_TRAINING"), true);
    assert.equal((await S.attentionList(director.ctx)).some((a: any) => a.userId === staff2.u.id && a.kind === "CERT_EXPIRING"), true);

    assert.equal((await S.employeeDetail(director.ctx, staff.u.id)).assignments[0].status, "OVERDUE");
    assert.equal((await S.employeeDetail(staff.ctx, staff.u.id)).fullName, "nstaff");   // own record
    await rej(S.employeeDetail(staff.ctx, staff2.u.id), "not_found");                      // a colleague's record
    await rej(S.employeeDetail(foreign.ctx, staff.u.id), "not_found");

    const csv = await S.metricsCsv(director.ctx, {});
    assert.ok(csv.includes("'=cmd|") && !csv.includes(",=cmd|"), "formula injection must be neutralised");
    await rej(S.metricsCsv(staff.ctx, {}), "forbidden");

    // reminders: created once, and a second run adds nothing for the same items
    const first = await Rm.runReminders();
    assert.ok(first.certificates >= 1 && first.overdue >= 1);
    const n1 = await owner.notification.count({ where: { userId: { in: [staff.u.id, staff2.u.id] } } });
    const second = await Rm.runReminders();
    const n2 = await owner.notification.count({ where: { userId: { in: [staff.u.id, staff2.u.id] } } });
    assert.equal(n1, n2); assert.ok(second.created <= first.created);
    assert.ok(await owner.notification.count({ where: { userId: staff2.u.id, type: "CERTIFICATE_EXPIRING" } }) === 1);
  } finally {
    await owner.$disconnect();
  }
});
