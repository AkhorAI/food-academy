// Integration test for Stage 7 — needs PostgreSQL (DIRECT_URL = owner role, DATABASE_URL = academy_app) after migrate + db:harden.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

const run = !!process.env.DIRECT_URL && !!process.env.DATABASE_URL;
const opts = { skip: run ? false : "DB env not set" };

test("Practical + Standards: roles, computed outcome, four-eyes, versions, ack, isolation", opts, async () => {
  const P = await import("../modules/practical/practical-service.ts");
  const S = await import("../modules/standards/standards-service.ts");
  const { scopeFromGrants } = await import("../lib/rbac/scope.ts");
  const owner = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
  const tag = Date.now().toString(36).toUpperCase().slice(-4);
  const cc = `P${String.fromCharCode(65 + (parseInt(tag, 36) % 26))}`;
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
    const A = await owner.country.create({ data: { code: cc, name: `PA${tag}`, enabledLangs: ["en"] } });
    const B = await owner.country.create({ data: { code: cc2, name: `PB${tag}`, enabledLangs: ["en"] } });
    const r = await owner.region.create({ data: { countryId: A.id, name: `r-${tag}` } });
    const x = await owner.restaurant.create({ data: { countryId: A.id, regionId: r.id, code: `${cc}-P${tag}`, name: "X" } });
    const pos = await owner.position.upsert({ where: { code: "CASHIER" }, update: {}, create: { code: "CASHIER", nameEn: "Cashier" } });
    const R = { countryId: A.id, regionId: r.id, restaurantId: x.id };
    const author = await mk("pauthor", "CONTENT_AUTHOR", "COUNTRY", { countryId: A.id, regionId: null, restaurantId: null });
    const reviewer = await mk("previewer", "CONTENT_REVIEWER", "COUNTRY", { countryId: A.id, regionId: null, restaurantId: null });
    const trainer = await mk("ptrainer", "SHIFT_MANAGER", "RESTAURANT", R);
    const director = await mk("pdirector", "RESTAURANT_DIRECTOR", "RESTAURANT", R);
    const staff = await mk("pstaff", "STAFF", "RESTAURANT", R);
    const foreign = await mk("pforeign", "CONTENT_AUTHOR", "COUNTRY", { countryId: B.id, regionId: null, restaurantId: null });
    for (const u of [trainer, director, staff]) await owner.employment.create({ data: { userId: u.u.id, restaurantId: x.id, countryId: A.id, positionId: pos.id, hiredAt: new Date() } });

    // ── template: author creates, four-eyes publish
    const tpl = await P.createTemplate(author.ctx, { code: `T-${tag}`, area: "CLEANLINESS", countryId: A.id, passPct: 80, evidenceRequired: false,
      translations: { en: { title: "Clean the grill" } },
      criteria: [{ maxScore: 1, isCritical: true, texts: { en: "Turns off the gas" } }, { maxScore: 3, isCritical: false, texts: { en: "Scrapes all residue" } }] }, meta);
    await P.transitionTemplate(author.ctx, tpl.id, "submit", meta);
    await rej(P.transitionTemplate(author.ctx, tpl.id, "approve", meta), "forbidden");
    await P.transitionTemplate(reviewer.ctx, tpl.id, "approve", meta);
    await P.transitionTemplate(reviewer.ctx, tpl.id, "publish", meta);
    await rej(P.getTemplateEditor(foreign.ctx, tpl.id), "not_found");

    // ── assessment: critical criterion failed → FAILED even with a high total
    const crit = (await owner.practicalCriterion.findMany({ where: { templateId: tpl.id }, orderBy: { sortOrder: "asc" } }));
    const a1 = await P.assignPractical(trainer.ctx, { templateId: tpl.id, employeeId: staff.u.id }, meta);
    await rej(P.assignPractical(trainer.ctx, { templateId: tpl.id, employeeId: trainer.u.id }, meta), "self_assessment");
    await rej(P.evaluate(director.ctx, a1.id, { results: [], evidenceMediaIds: [] }, meta), "not_found"); // only the assigned trainer evaluates
    await rej(P.evaluate(trainer.ctx, a1.id, { results: [{ criterionId: crit[0].id, score: 0 }], evidenceMediaIds: [] }, meta), "invalid_results"); // incomplete
    await P.evaluate(trainer.ctx, a1.id, { results: [{ criterionId: crit[0].id, score: 0 }, { criterionId: crit[1].id, score: 3 }], evidenceMediaIds: [] }, meta);
    await rej(P.decide(trainer.ctx, a1.id, { decision: "APPROVE" }, meta), "not_found"); // a shift manager has no approve permission (and may not approve his own evaluation anyway)
    await rej(P.decide(staff.ctx, a1.id, { decision: "APPROVE" }, meta), "not_found");
    await P.decide(director.ctx, a1.id, { decision: "APPROVE" }, meta);
    assert.equal((await owner.practicalAssessment.findUnique({ where: { id: a1.id } }))!.status, "FAILED");
    const a2 = await P.startRetraining(trainer.ctx, a1.id, meta);
    assert.equal((await owner.practicalAssessment.findUnique({ where: { id: a2.id } }))!.attemptNo, 2);
    await P.evaluate(trainer.ctx, a2.id, { results: [{ criterionId: crit[0].id, score: 1 }, { criterionId: crit[1].id, score: 3 }], evidenceMediaIds: [] }, meta);
    await P.decide(director.ctx, a2.id, { decision: "APPROVE" }, meta);
    assert.equal((await owner.practicalAssessment.findUnique({ where: { id: a2.id } }))!.status, "PASSED");
    assert.equal((await P.skillsOf(director.ctx, staff.u.id)).length >= 1, true);
    assert.ok(await owner.notification.count({ where: { userId: director.u.id } }) >= 1);

    // ── standards: versions, effective dates, ack, supersede
    const std = await S.createStandard(author.ctx, { code: `STD-${tag}`, type: "SOP", area: "GENERAL", countryId: A.id, title: "Grill SOP" }, meta);
    const body = [{ type: "text", text: "Wipe the grill." }];
    await S.saveStandardTranslation(author.ctx, std.versionId, { lang: "en", title: "Grill SOP", blocks: body }, meta);
    await S.setStandardMeta(author.ctx, std.versionId, { effectiveFrom: new Date(Date.now() - 86400000).toISOString().slice(0, 10) }, meta);
    await S.transitionStandard(author.ctx, std.versionId, "submit", undefined, meta);
    await rej(S.transitionStandard(author.ctx, std.versionId, "approve", undefined, meta), "forbidden");
    await S.setStandardTranslationStatus(reviewer.ctx, std.versionId, "en", "REVIEWED", meta);
    await S.transitionStandard(reviewer.ctx, std.versionId, "approve", undefined, meta);
    await S.transitionStandard(reviewer.ctx, std.versionId, "publish", undefined, meta);
    const list = await S.listStandards(staff.ctx, {});
    assert.equal(list.some((s: any) => s.code === `STD-${tag}` && s.acknowledged === false), true);
    await S.acknowledge(staff.ctx, std.versionId, meta);
    assert.equal((await S.listStandards(staff.ctx, {})).find((s: any) => s.code === `STD-${tag}`)!.acknowledged, true);
    await rej(S.getStandardForReader(foreign.ctx, std.standardId), "not_found");

    const v2 = await S.startNewStandardVersion(author.ctx, std.standardId, meta);
    await S.setStandardMeta(author.ctx, v2.versionId, { effectiveFrom: new Date(Date.now() - 3600000).toISOString().slice(0, 10) }, meta);
    await S.transitionStandard(author.ctx, v2.versionId, "submit", undefined, meta);
    await S.setStandardTranslationStatus(reviewer.ctx, v2.versionId, "en", "REVIEWED", meta);
    await S.transitionStandard(reviewer.ctx, v2.versionId, "approve", undefined, meta);
    await S.transitionStandard(reviewer.ctx, v2.versionId, "publish", undefined, meta);
    assert.equal((await owner.standardVersion.findUnique({ where: { id: std.versionId } }))!.status, "ARCHIVED"); // previous version superseded
    assert.equal((await S.getStandardForReader(staff.ctx, std.standardId)).versionNo, 2);
    assert.equal((await S.getStandardForReader(staff.ctx, std.standardId)).acknowledgedAt, null); // must confirm the new version again
  } finally {
    await owner.$disconnect();
  }
});
