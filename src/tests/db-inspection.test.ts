// Integration test for Stage 8 — needs PostgreSQL (DIRECT_URL = owner role, DATABASE_URL = academy_app) after migrate + db:harden.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

const run = !!process.env.DIRECT_URL && !!process.env.DATABASE_URL;
const opts = { skip: run ? false : "DB env not set" };

test("Inspection: scoring, automatic corrective actions, four-eyes, immutability, isolation", opts, async () => {
  const I = await import("../modules/inspection/inspection-service.ts");
  const { scopeFromGrants } = await import("../lib/rbac/scope.ts");
  const owner = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
  const tag = Date.now().toString(36).toUpperCase().slice(-4);
  const cc = `I${String.fromCharCode(65 + (parseInt(tag, 36) % 26))}`;
  const cc2 = `${cc[0]}${String.fromCharCode(65 + ((cc.charCodeAt(1) - 64) % 26))}`;
  const meta = { ip: "127.0.0.1", userAgent: "test" };
  const rej = (p: Promise<unknown>, code: string) => assert.rejects(p, (e: any) => e?.code === code, `expected ${code}`);
  const mk = async (name: string, role: any, scopeType: any, ids: Record<string, string | null>) => {
    const u = await owner.user.create({ data: { email: `${name}-${tag}@test.local`.toLowerCase(), fullName: name, passwordHash: "x", preferredLang: "en" } });
    await owner.roleAssignment.create({ data: { userId: u.id, role, scopeType, countryId: ids.countryId, regionId: ids.regionId, restaurantId: ids.restaurantId, scopeKey: `${role}|${scopeType}|${ids.restaurantId ?? ids.countryId ?? "g"}` } });
    const grant = { role, scopeType, ...ids };
    return { u, ctx: { user: { id: u.id, preferredLang: "en" }, session: {}, grants: [grant], scope: scopeFromGrants([grant] as any), gate: "ok", csrf: "" } as any };
  };
  try {
    const A = await owner.country.create({ data: { code: cc, name: `IA${tag}`, enabledLangs: ["en"] } });
    const B = await owner.country.create({ data: { code: cc2, name: `IB${tag}`, enabledLangs: ["en"] } });
    const r = await owner.region.create({ data: { countryId: A.id, name: `r-${tag}` } });
    const x = await owner.restaurant.create({ data: { countryId: A.id, regionId: r.id, code: `${cc}-I${tag}`, name: "X" } });
    const pos = await owner.position.upsert({ where: { code: "CASHIER" }, update: {}, create: { code: "CASHIER", nameEn: "Cashier" } });
    const R = { countryId: A.id, regionId: r.id, restaurantId: x.id };
    const author = await mk("iauthor", "QUALITY_MANAGER", "COUNTRY", { countryId: A.id, regionId: null, restaurantId: null });
    const reviewer = await mk("ireviewer", "CONTENT_REVIEWER", "COUNTRY", { countryId: A.id, regionId: null, restaurantId: null });
    const inspector = await mk("iinspector", "SHIFT_MANAGER", "RESTAURANT", R);
    const director = await mk("idirector", "RESTAURANT_DIRECTOR", "RESTAURANT", R);
    const staff = await mk("istaff", "STAFF", "RESTAURANT", R);
    const foreign = await mk("iforeign", "SHIFT_MANAGER", "COUNTRY", { countryId: B.id, regionId: null, restaurantId: null });
    for (const u of [inspector, director, staff]) await owner.employment.create({ data: { userId: u.u.id, restaurantId: x.id, countryId: A.id, positionId: pos.id, hiredAt: new Date() } });

    const tpl = await I.createTemplate(author.ctx, { code: `CK-${tag}`, type: "DAILY", area: "CLEANLINESS", countryId: A.id, passPct: 90, evidenceOnFail: false,
      translations: { en: { title: "Daily kitchen check" } },
      items: [{ maxScore: 1, severityIfFail: "MAJOR", isMandatoryControl: false, texts: { en: "Floors are clean" } }, { maxScore: 1, severityIfFail: "MINOR", isMandatoryControl: false, texts: { en: "Bins emptied" } }] }, meta);
    await I.transitionTemplate(author.ctx, tpl.id, "submit", meta);
    await rej(I.transitionTemplate(author.ctx, tpl.id, "approve", meta), "four_eyes"); // QM has both permissions, but is the author
    await I.transitionTemplate(reviewer.ctx, tpl.id, "approve", meta);
    await I.transitionTemplate(reviewer.ctx, tpl.id, "publish", meta);
    await rej(I.getTemplateEditor(foreign.ctx, tpl.id), "not_found");

    await rej(I.startInspection(staff.ctx, { templateId: tpl.id, restaurantId: x.id }, meta), "not_found"); // staff cannot inspect
    await rej(I.startInspection(foreign.ctx, { templateId: tpl.id, restaurantId: x.id }, meta), "not_found");
    const ins = await I.startInspection(inspector.ctx, { templateId: tpl.id, restaurantId: x.id }, meta);
    assert.equal((await I.startInspection(inspector.ctx, { templateId: tpl.id, restaurantId: x.id }, meta)).id, ins.id); // resumes the open one
    const items = await owner.checklistItem.findMany({ where: { templateId: tpl.id }, orderBy: { sortOrder: "asc" } });
    await rej(I.completeInspection(inspector.ctx, ins.id, { results: [{ itemId: items[0].id, result: "PASS" }] }, meta), "invalid_results");
    await rej(I.completeInspection(inspector.ctx, ins.id, { results: [{ itemId: items[0].id, result: "FAIL" }, { itemId: items[1].id, result: "PASS" }] }, meta), "invalid_results"); // FAIL without note
    await rej(I.completeInspection(director.ctx, ins.id, { results: [] }, meta), "not_found"); // only the inspector completes

    const out = await I.completeInspection(inspector.ctx, ins.id, { results: [{ itemId: items[0].id, result: "FAIL", note: "sticky floor", responsibleId: staff.u.id }, { itemId: items[1].id, result: "PASS" }] }, meta);
    assert.equal(out.scorePct, 50); assert.equal(out.passed, false); assert.equal(out.findings, 1);
    await rej(I.completeInspection(inspector.ctx, ins.id, { results: [{ itemId: items[0].id, result: "PASS" }, { itemId: items[1].id, result: "PASS" }] }, meta), "bad_transition");
    const ca = await owner.correctiveAction.findFirstOrThrow({ where: { restaurantId: x.id } });
    assert.equal(ca.severity, "MAJOR"); assert.equal(ca.assigneeId, staff.u.id); assert.ok(ca.dueAt && ca.dueAt > new Date());
    assert.ok(await owner.notification.count({ where: { userId: director.u.id, type: "AUDIT_FINDING" } }) >= 1);
    // a closed inspection cannot be edited, even directly in the database
    await assert.rejects(owner.inspection.update({ where: { id: ins.id }, data: { scorePct: 100 } }));

    // corrective flow: assignee fixes, a different manager verifies
    await rej(I.correctiveAction(inspector.ctx, ca.id, "start", {}, meta), "not_found"); // inspector is neither assignee nor manager
    await I.correctiveAction(staff.ctx, ca.id, "start", {}, meta);
    await rej(I.correctiveAction(staff.ctx, ca.id, "resolve", { note: "x" }, meta), "reason_required");
    await I.correctiveAction(staff.ctx, ca.id, "resolve", { note: "Mopped and re-checked" }, meta);
    await rej(I.correctiveAction(staff.ctx, ca.id, "verify", {}, meta), "forbidden"); // assignee has no manage permission
    await I.correctiveAction(director.ctx, ca.id, "reopen", { note: "Still sticky near the fryer" }, meta);
    await I.correctiveAction(staff.ctx, ca.id, "resolve", { note: "Degreased the area" }, meta);
    await I.correctiveAction(director.ctx, ca.id, "verify", {}, meta);
    assert.equal((await owner.correctiveAction.findUnique({ where: { id: ca.id } }))!.status, "VERIFIED");
    await assert.rejects(owner.correctiveAction.update({ where: { id: ca.id }, data: { description: "tampered" } })); // verified = final
    const seen = await I.listCorrective(director.ctx, {});
    assert.equal(seen.some((c: any) => c.id === ca.id && c.status === "VERIFIED"), true);
    assert.equal((await I.listCorrective(foreign.ctx, {})).length, 0);
  } finally {
    await owner.$disconnect();
  }
});
