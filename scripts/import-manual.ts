// Imports content/manual/pack.json into the database (idempotent: existing course slugs are skipped).
// Run as the OWNER role:  DIRECT_URL=... npm run content:import   (add --publish only on a dev machine)
//
// Safety: imported lessons are NOT visible to learners. EN is the source text (DRAFT until a reviewer marks it REVIEWED),
// UZ is a machine translation (MACHINE). Default state: IN_REVIEW. --publish skips review and is for development only.
import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { validateBlocks } from "../src/lib/content/blocks.ts";

const publish = process.argv.includes("--publish");
if (publish && process.env.NODE_ENV === "production") { console.error("--publish is refused in production"); process.exit(1); }
const url = process.env.DIRECT_URL; if (!url) { console.error("DIRECT_URL is required"); process.exit(1); }
const db = new PrismaClient({ datasourceUrl: url });
const pack = JSON.parse(readFileSync(new URL("../content/manual/pack.json", import.meta.url), "utf8"));

async function main() {
  let made = 0;
  for (const c of pack.courses) {
    // `db:seed` creates empty skeleton courses with the same slugs: those are FILLED, only a course that already has modules is skipped.
    const existing = await db.course.findUnique({ where: { slug: c.slug }, include: { _count: { select: { modules: true } } } });
    if (existing && existing._count.modules > 0) { console.log("skip", c.slug); continue; }
    await db.$transaction(async (tx) => {
      if (existing) await tx.courseTranslation.deleteMany({ where: { courseId: existing.id, lang: { in: ["en", "uz"] } } });
      const course = existing ? await tx.course.update({ where: { id: existing.id }, data: { area: c.area, sourceRef: c.sourceRef, fallbackLang: "en", status: publish ? "PUBLISHED" : "DRAFT",
        translations: { create: [{ lang: "en", title: c.title.en, status: publish ? "REVIEWED" : "DRAFT" }, { lang: "uz", title: c.title.uz, status: "MACHINE" }] } } })
        : await tx.course.create({ data: { slug: c.slug, area: c.area, sourceRef: c.sourceRef, fallbackLang: "en", status: publish ? "PUBLISHED" : "DRAFT",
        translations: { create: [{ lang: "en", title: c.title.en, status: publish ? "REVIEWED" : "DRAFT" }, { lang: "uz", title: c.title.uz, status: "MACHINE" }] } } });
      let prev: string | null = null; let mi = 0;
      for (const m of c.modules) {
        const mod = await tx.module.create({ data: { courseId: course.id, slug: m.slug, sortOrder: mi++, translations: { create: [{ lang: "en", title: m.title.en }, { lang: "uz", title: m.title.uz }] } } });
        let li = 0;
        for (const l of m.lessons) {
          const en = validateBlocks(l.blocks.en); const uz = validateBlocks(l.blocks.uz, { allowEmpty: true });
          const lesson = await tx.lesson.create({ data: { moduleId: mod.id, slug: l.slug, sortOrder: li++ } });
          const trs = [{ lang: "en" as const, title: l.title.en, blocks: en as object[], status: publish ? "REVIEWED" as const : "DRAFT" as const }];
          if (uz.length) trs.push({ lang: "uz" as never, title: l.title.uz, blocks: uz as object[], status: "MACHINE" as never });
          const v = await tx.lessonVersion.create({ data: { lessonId: lesson.id, versionNo: 1, status: publish ? "PUBLISHED" : "IN_REVIEW", submittedAt: new Date(), publishedAt: publish ? new Date() : null, translations: { create: trs } } });
          if (publish) await tx.lesson.update({ where: { id: lesson.id }, data: { currentVersionId: v.id } });
          if (prev) await tx.lessonPrerequisite.create({ data: { lessonId: lesson.id, requiresLessonId: prev } }); // sequential unlocking by default
          prev = lesson.id; made++;
        }
      }
    }, { timeout: 120_000 });
    console.log("imported", c.slug);
  }
  console.log("lessons created:", made);
}
main().finally(() => db.$disconnect());
