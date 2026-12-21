// Integration test for Stage 5 — needs PostgreSQL (DIRECT_URL = owner role, DATABASE_URL = academy_app) after migrate + db:harden.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

const run = !!process.env.DIRECT_URL && !!process.env.DATABASE_URL;
const opts = { skip: run ? false : "DB env not set" };

test("Academy: workflow, four-eyes, locking, time gate, country isolation", opts, async () => {
  const C = await import("../modules/content/content-service.ts");
  const Lr = await import("../modules/learning/learning-service.ts");
  const { scopeFromGrants } = await import("../lib/rbac/scope.ts");
  const owner = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
  const tag = Date.now().toString(36).toUpperCase().slice(-4);
  const cc = `L${String.fromCharCode(65 + (parseInt(tag, 36) % 26))}`;
  const meta = { ip: "127.0.0.1", userAgent: "test" };
  const rej = (p: Promise<unknown>, code: string) => assert.rejects(p, (e: any) => e?.code === code, `expected ${code}`);
  const mk = async (name: string, role: any, scopeType: any, ids: Record<string, string | null>) => {
    const u = await owner.user.create({ data: { email: `${name}-${tag}@test.local`.toLowerCase(), fullName: name, passwordHash: "x", preferredLang: "en" } });
    await owner.roleAssignment.create({ data: { userId: u.id, role, scopeType, countryId: ids.countryId, regionId: ids.regionId, restaurantId: ids.restaurantId, scopeKey: `${role}|${scopeType}|${ids.restaurantId ?? ids.countryId ?? "g"}` } });
    const grant = { role, scopeType, ...ids };
    return { u, ctx: { user: { id: u.id, preferredLang: "en" }, session: {}, grants: [grant], scope: scopeFromGrants([grant] as any), gate: "ok", csrf: "" } as any };
  };
  try {
    const A = await owner.country.create({ data: { code: cc, name: `LA${tag}`, enabledLangs: ["en"] } });
    const B = await owner.country.create({ data: { code: `${cc[0]}${String.fromCharCode(65 + ((cc.charCodeAt(1) - 64) % 26))}`, name: `LB${tag}`, enabledLangs: ["en"] } });
    const r = await owner.region.create({ data: { countryId: A.id, name: `r-${tag}` } });
    const x = await owner.restaurant.create({ data: { countryId: A.id, regionId: r.id, code: `${cc}-L${tag}`, name: "X" } });
    const pos = await owner.position.upsert({ where: { code: "CASHIER" }, update: {}, create: { code: "CASHIER", nameEn: "Cashier" } });
    const author = await mk("author", "CONTENT_AUTHOR", "COUNTRY", { countryId: A.id, regionId: null, restaurantId: null });
    const reviewer = await mk("reviewer", "CONTENT_REVIEWER", "COUNTRY", { countryId: A.id, regionId: null, restaurantId: null });
    const foreignAuthor = await mk("fauthor", "CONTENT_AUTHOR", "COUNTRY", { countryId: B.id, regionId: null, restaurantId: null });
    const learner = await mk("learner", "STAFF", "RESTAURANT", { countryId: A.id, regionId: r.id, restaurantId: x.id });
    await owner.employment.create({ data: { userId: learner.u.id, restaurantId: x.id, countryId: A.id, positionId: pos.id, hiredAt: new Date() } });

    const course = await C.createCourse(author.ctx, { slug: `c-${tag.toLowerCase()}`, title: "Course", countryId: A.id }, meta);
    await rej(C.getCourseTree(foreignAuthor.ctx, course.id), "not_found"); // other country's content is invisible

    const m = await C.addModule(author.ctx, { courseId: course.id, slug: "m1", title: "Module" }, meta);
    const l1 = await C.addLesson(author.ctx, { moduleId: m.id, slug: "l1", title: "L1" }, meta);
    const l2 = await C.addLesson(author.ctx, { moduleId: m.id, slug: "l2", title: "L2" }, meta);
    await C.setPrerequisite(author.ctx, l2.lessonId, l1.lessonId, true, meta);
    await rej(C.setPrerequisite(author.ctx, l1.lessonId, l2.lessonId, true, meta), "cycle");

    await rej(C.transitionVersion(author.ctx, l1.versionId, "submit", undefined, meta), "fallback_missing"); // empty
    await C.saveTranslation(author.ctx, l1.versionId, { lang: "en", title: "L1", blocks: [{ type: "text", text: "Wash hands for 20 seconds." }] }, meta);
    await C.saveTranslation(author.ctx, l2.versionId, { lang: "en", title: "L2", blocks: [{ type: "text", text: "Sanitise surfaces." }] }, meta);
    await rej(C.saveTranslation(author.ctx, l1.versionId, { lang: "en", title: "x", blocks: [{ type: "html", text: "<b>" }] }, meta), "invalid_blocks");
    for (const l of [l1, l2]) await C.transitionVersion(author.ctx, l.versionId, "submit", undefined, meta);
    await rej(C.transitionVersion(author.ctx, l1.versionId, "approve", undefined, meta), "forbidden"); // author has no review permission
    for (const l of [l1, l2]) {
      await C.transitionVersion(reviewer.ctx, l.versionId, "approve", undefined, meta);
      await rej(C.transitionVersion(reviewer.ctx, l.versionId, "publish", undefined, meta), "fallback_unreviewed");
      await C.setTranslationStatus(reviewer.ctx, l.versionId, "en", "REVIEWED", meta);
      await C.transitionVersion(reviewer.ctx, l.versionId, "publish", undefined, meta);
    }
    await C.setCourseStatus(reviewer.ctx, course.id, "PUBLISHED", meta);

    await rej(Lr.getCourseForLearner(learner.ctx, course.id), "not_found"); // not assigned
    const rd = await mk("rdir", "RESTAURANT_DIRECTOR", "RESTAURANT", { countryId: A.id, regionId: r.id, restaurantId: x.id });
    await Lr.assignCourse(rd.ctx, { userId: learner.u.id, courseId: course.id }, meta);

    await rej(Lr.getLesson(learner.ctx, l2.lessonId), "lesson_locked"); // sequential unlocking, enforced on the server
    const first = await Lr.getLesson(learner.ctx, l1.lessonId);
    assert.ok(first.blocks.length === 1 && first.minSeconds >= 10);
    await rej(Lr.completeLesson(learner.ctx, l1.lessonId, meta), "too_fast"); // cannot complete instantly
    await owner.lessonProgress.updateMany({ where: { userId: learner.u.id }, data: { secondsSpent: 600 } }); // simulate time spent
    await Lr.completeLesson(learner.ctx, l1.lessonId, meta);
    const second = await Lr.getLesson(learner.ctx, l2.lessonId);
    assert.equal(second.title, "L2");

    // published versions are immutable
    await rej(C.saveTranslation(author.ctx, l1.versionId, { lang: "en", title: "x", blocks: [] }, meta), "not_editable");
    const nv = await C.startNewVersion(author.ctx, l1.lessonId, meta);
    assert.ok(nv.versionId);
    // learner still sees the PUBLISHED version while the new draft is edited
    const again = await Lr.getLesson(learner.ctx, l1.lessonId);
    assert.equal(again.blocks.length, 1);
  } finally { await owner.$disconnect(); }
});
