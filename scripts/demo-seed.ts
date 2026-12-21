// Demo data: one country / region / restaurant, a user for every role, published course + test + standards,
// practical assessments, an inspection with findings. Run AFTER db:seed, content:import and questions:import.
//   npm run demo:seed        (needs DIRECT_URL and DATABASE_URL; never run it in production)
import { PrismaClient } from "@prisma/client";
import { hash } from "@node-rs/argon2";
import { scopeFromGrants } from "../src/lib/rbac/scope.ts";
import * as Q from "../src/modules/quiz/quiz-service.ts";
import * as S from "../src/modules/standards/standards-service.ts";
import * as P from "../src/modules/practical/practical-service.ts";
import * as I from "../src/modules/inspection/inspection-service.ts";
import { runReminders } from "../src/modules/analytics/reminders.ts";

if (process.env.NODE_ENV === "production") throw new Error("demo seed must not run in production");
const db = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
const PASSWORD = process.env.DEMO_PASSWORD ?? "Lantern-Harbor-Maple-2026!";
const meta = { ip: "127.0.0.1", userAgent: "demo-seed" };
const day = 86400000;

async function mk(email: string, fullName: string, role: string, scopeType: string, ids: { countryId?: string; regionId?: string; restaurantId?: string }, lang = "uz") {
  const passwordHash = await hash(PASSWORD, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  const u = await db.user.upsert({ where: { email }, update: {}, create: { email, fullName, passwordHash, mustChangePassword: false, preferredLang: lang as never } });
  const scopeKey = `${role}|${scopeType}|${ids.restaurantId ?? ids.regionId ?? ids.countryId ?? "*"}`;
  await db.roleAssignment.upsert({ where: { userId_scopeKey: { userId: u.id, scopeKey } }, update: {}, create: { userId: u.id, role: role as never, scopeType: scopeType as never, countryId: ids.countryId, regionId: ids.regionId, restaurantId: ids.restaurantId, scopeKey } });
  const grant = { role, scopeType, countryId: ids.countryId ?? null, regionId: ids.regionId ?? null, restaurantId: ids.restaurantId ?? null };
  return { u, ctx: { user: { id: u.id, preferredLang: lang }, session: {}, grants: [grant], scope: scopeFromGrants([grant] as never), gate: "ok", csrf: "" } as never };
}

async function main() {
  const pos = async (code: string, nameEn: string) => db.position.upsert({ where: { code }, update: {}, create: { code, nameEn } });
  const cashier = await pos("CASHIER", "Cashier"); const grill = await pos("GRILL", "Beef grill");
  const country = await db.country.upsert({ where: { code: "UZ" }, update: {}, create: { code: "UZ", name: "Uzbekistan", defaultLang: "uz", enabledLangs: ["uz", "ru", "en"], timezone: "Asia/Tashkent" } });
  const region = (await db.region.findFirst({ where: { countryId: country.id, name: "Tashkent" } })) ?? await db.region.create({ data: { countryId: country.id, name: "Tashkent" } });
  const rest = await db.restaurant.upsert({ where: { code: "UZ-TSH01" }, update: {}, create: { countryId: country.id, regionId: region.id, code: "UZ-TSH01", name: "Mom's Touch Chilonzor", address: "Chilonzor, Tashkent" } });
  const R = { countryId: country.id, regionId: region.id, restaurantId: rest.id }; const C = { countryId: country.id };

  const author = await mk("author@demo.test", "Dilnoza Rahimova", "CONTENT_AUTHOR", "GLOBAL", {}, "en");
  const reviewer = await mk("reviewer@demo.test", "Timur Yusupov", "CONTENT_REVIEWER", "GLOBAL", {}, "en");
  const qm = await mk("quality@demo.test", "Madina Ergasheva", "QUALITY_MANAGER", "COUNTRY", C, "en");
  const ceo = await mk("ceo@demo.test", "Rustam Karimov", "COUNTRY_CEO", "COUNTRY", C, "ru");
  const director = await mk("director@demo.test", "Aziza Nazarova", "RESTAURANT_DIRECTOR", "RESTAURANT", R, "uz");
  const manager = await mk("manager@demo.test", "Jasur Alimov", "SHIFT_MANAGER", "RESTAURANT", R, "uz");
  const staff = await mk("staff@demo.test", "Malika Tursunova", "STAFF", "RESTAURANT", R, "uz");
  const staff2 = await mk("staff2@demo.test", "Sardor Ismoilov", "STAFF", "RESTAURANT", R, "uz");
  const staff3 = await mk("staff3@demo.test", "Nilufar Saidova", "STAFF", "RESTAURANT", R, "uz");
  for (const [u, p] of [[director, cashier], [manager, grill], [staff, cashier], [staff2, grill], [staff3, cashier]] as const)
    if (!(await db.employment.findFirst({ where: { userId: u.u.id, endedAt: null } }))) await db.employment.create({ data: { userId: u.u.id, restaurantId: rest.id, countryId: country.id, positionId: p.id, hiredAt: new Date(Date.now() - 200 * day) } });

  // ── content: publish two imported courses (every lesson), questions, a quiz
  const slugs = ["food-safety", "cleanliness-equipment"];
  const courses = await db.course.findMany({ where: { slug: { in: slugs } }, include: { modules: { include: { lessons: true } } } });
  for (const c of courses) {
    await db.course.update({ where: { id: c.id }, data: { status: "PUBLISHED" } });
    for (const m of c.modules) for (const l of m.lessons) {
      const v = await db.lessonVersion.findFirst({ where: { lessonId: l.id }, orderBy: { versionNo: "desc" } }); if (!v) continue;
      await db.lessonVersion.update({ where: { id: v.id }, data: { status: "PUBLISHED" } });
      await db.lessonVersionTranslation.updateMany({ where: { lessonVersionId: v.id, lang: "en" }, data: { status: "REVIEWED" } });
      await db.lesson.update({ where: { id: l.id }, data: { currentVersionId: v.id } });
    }
    await db.courseTranslation.updateMany({ where: { courseId: c.id, lang: "en" }, data: { status: "REVIEWED" } });
  }
  const fs = courses.find((c) => c.slug === "food-safety")!;
  const lessons = fs.modules.sort((a, b) => a.sortOrder - b.sortOrder).flatMap((m) => m.lessons.sort((a, b) => a.sortOrder - b.sortOrder));
  const done = async (userId: string, n: number) => { for (const l of lessons.slice(0, n)) {
    const l2 = await db.lesson.findUnique({ where: { id: l.id } }); if (!l2?.currentVersionId) continue;
    if (!(await db.lessonProgress.findFirst({ where: { userId, lessonId: l.id } }))) await db.lessonProgress.create({ data: { userId, lessonId: l.id, lessonVersionId: l2.currentVersionId, status: "COMPLETED", startedAt: new Date(Date.now() - 3 * day), completedAt: new Date(Date.now() - 2 * day), secondsSpent: 120 } }); } };
  await done(staff2.u.id, lessons.length); await done(staff.u.id, 6); await done(staff3.u.id, 2);
  const asg = async (userId: string, courseId: string, dueDays: number) => { if (!(await db.assignment.findFirst({ where: { userId, courseId } }))) await db.assignment.create({ data: { userId, courseId, source: "MANUAL", assignedById: director.u.id, dueAt: new Date(Date.now() + dueDays * day) } }); };
  for (const u of [staff, staff2, staff3]) await asg(u.u.id, fs.id, u.u === staff3.u ? -3 : 14); // staff3 is overdue
  await asg(staff.u.id, courses.find((c) => c.slug === "cleanliness-equipment")!.id, 21);

  await db.question.updateMany({ where: { status: "DRAFT" }, data: { status: "PUBLISHED" } });
  await db.questionTranslation.updateMany({ data: { status: "REVIEWED" } });
  const qs = await db.question.findMany({ where: { status: "PUBLISHED", area: "CLEANLINESS" }, take: 10, orderBy: { code: "asc" } });
  const quiz = await Q.createQuiz(author.ctx, { code: "QZ-FOODSAFETY", courseId: fs.id, passScorePct: 80, maxAttempts: 3, timeLimitSec: 900, retakeCooldownSec: 0, certValidityMonths: 12 }, meta);
  await Q.setQuizQuestions(author.ctx, quiz.id, { questionIds: qs.map((q) => q.id) }, meta);
  await Q.publishQuiz(reviewer.ctx, quiz.id, meta);

  // ── standards
  const mkStd = async (code: string, title: string, type: string, text: string[]) => {
    const s = await S.createStandard(author.ctx, { code, type, area: "GENERAL", countryId: null, title }, meta);
    await S.saveStandardTranslation(author.ctx, s.versionId, { lang: "en", title, blocks: [{ type: "heading", text: title }, ...text.map((t) => ({ type: "text", text: t })), { type: "callout", tone: "warning", text: "Never skip the check. If in doubt, stop and call your shift manager." }] }, meta);
    await S.setStandardMeta(author.ctx, s.versionId, { effectiveFrom: new Date(Date.now() - 5 * day).toISOString().slice(0, 10) }, meta);
    await S.transitionStandard(author.ctx, s.versionId, "submit", undefined, meta);
    await S.setStandardTranslationStatus(reviewer.ctx, s.versionId, "en", "REVIEWED", meta);
    await S.transitionStandard(reviewer.ctx, s.versionId, "approve", undefined, meta);
    await S.transitionStandard(reviewer.ctx, s.versionId, "publish", undefined, meta);
    return s;
  };
  await mkStd("FS-FRYER-OIL", "Fryer oil quality control", "FOOD_SAFETY", ["Test the oil with the test strip at the start of every shift and record the result.", "Replace the oil immediately when the acid value is above the limit or the oil is dark and foaming.", "Filter the oil twice a day and never top up with more than one third fresh oil."]);
  const std2 = await mkStd("CL-HANDWASH", "Hand washing standard", "CLEANING", ["Wash hands for at least 20 seconds with soap before starting work and after every break.", "Use the paper towel to close the tap. Gloves are changed after every task, never washed."]);
  await S.acknowledge(manager.ctx, (await db.standardVersion.findFirstOrThrow({ where: { standardId: std2.standardId } })).id, meta);

  // ── practical
  const tpl = await P.createTemplate(author.ctx, { code: "PR-GRILL-CLEAN", area: "CLEANLINESS", countryId: null, passPct: 80, evidenceRequired: false,
    translations: { en: { title: "Clean the beef grill", instruction: "Watch the employee clean the grill from start to finish." }, uz: { title: "Mol go'shti grilini tozalash" } },
    criteria: [{ maxScore: 1, isCritical: true, texts: { en: "Turns the gas off and waits until the grill cools", uz: "Gazni o'chiradi" } }, { maxScore: 3, isCritical: false, texts: { en: "Scrapes all residue from the plates" } }, { maxScore: 2, isCritical: false, texts: { en: "Empties and cleans the grease tray" } }] }, meta);
  await P.transitionTemplate(author.ctx, tpl.id, "submit", meta); await P.transitionTemplate(reviewer.ctx, tpl.id, "approve", meta); await P.transitionTemplate(reviewer.ctx, tpl.id, "publish", meta);
  const crit = await db.practicalCriterion.findMany({ where: { templateId: tpl.id }, orderBy: { sortOrder: "asc" } });
  const a1 = await P.assignPractical(manager.ctx, { templateId: tpl.id, employeeId: staff3.u.id }, meta);
  await P.evaluate(manager.ctx, a1.id, { results: [{ criterionId: crit[0].id, score: 1 }, { criterionId: crit[1].id, score: 3 }, { criterionId: crit[2].id, score: 2 }], evidenceMediaIds: [] }, meta);
  await P.decide(director.ctx, a1.id, { decision: "APPROVE" }, meta);                                   // PASSED
  const a2 = await P.assignPractical(manager.ctx, { templateId: tpl.id, employeeId: staff.u.id }, meta);
  await P.evaluate(manager.ctx, a2.id, { results: [{ criterionId: crit[0].id, score: 0 }, { criterionId: crit[1].id, score: 3 }, { criterionId: crit[2].id, score: 2 }], evidenceMediaIds: [] }, meta); // critical failed → awaits director
  await P.assignPractical(manager.ctx, { templateId: tpl.id, employeeId: staff2.u.id }, meta);        // still to evaluate

  // ── checklist + inspection with findings
  const ck = await I.createTemplate(author.ctx, { code: "CK-OPENING", type: "OPENING", area: "CLEANLINESS", countryId: null, passPct: 90, evidenceOnFail: false, translations: { en: { title: "Restaurant opening checklist" }, uz: { title: "Restoranni ochish cheklisti" } },
    items: [["Floors are dry and clean", "MINOR", false], ["Hand-wash station has soap and paper towels", "MAJOR", false], ["Fridge temperature is 0–4 °C", "CRITICAL", true], ["Fryer oil test strip result is recorded", "MAJOR", true], ["Grill and prep surfaces are sanitised", "MAJOR", false], ["Bins are emptied and lined", "MINOR", false]]
      .map(([t, sev, mand]) => ({ maxScore: 1, severityIfFail: sev as never, isMandatoryControl: mand as boolean, texts: { en: t as string } })) }, meta);
  await I.transitionTemplate(author.ctx, ck.id, "submit", meta); await I.transitionTemplate(reviewer.ctx, ck.id, "approve", meta); await I.transitionTemplate(reviewer.ctx, ck.id, "publish", meta);
  const items = await db.checklistItem.findMany({ where: { templateId: ck.id }, orderBy: { sortOrder: "asc" } });
  const ins = await I.startInspection(manager.ctx, { templateId: ck.id, restaurantId: rest.id }, meta);
  await I.completeInspection(manager.ctx, ins.id, { results: items.map((it, i) => i === 1 ? { itemId: it.id, result: "FAIL", note: "No paper towels at the hand-wash station", responsibleId: staff.u.id } : i === 3 ? { itemId: it.id, result: "FAIL", note: "Oil test not recorded today", responsibleId: staff2.u.id } : i === 5 ? { itemId: it.id, result: "FAIL", note: "Bin by the fryer not lined", responsibleId: null } : { itemId: it.id, result: "PASS" }) }, meta);
  const cas = await db.correctiveAction.findMany({ where: { restaurantId: rest.id }, orderBy: { severity: "asc" } });
  await I.correctiveAction(staff.ctx, cas.find((c) => c.assigneeId === staff.u.id)!.id, "start", {}, meta);
  await db.$executeRawUnsafe(`UPDATE "CorrectiveAction" SET "dueAt" = now() - interval '2 days' WHERE id = '${cas.find((c) => c.assigneeId === staff2.u.id)!.id}'`); // one overdue finding
  await db.certificate; // (certificates are created when a learner passes the test)
  console.log(JSON.stringify(await runReminders()));
  console.log("demo ready. password for all demo users:", PASSWORD);
}
main().then(() => db.$disconnect()).catch((e) => { console.error(e); process.exit(1); });
