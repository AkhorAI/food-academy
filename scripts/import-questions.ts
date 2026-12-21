// Imports a question-bank JSON (content/seed/question-bank.*.json) as DRAFT questions. Idempotent by code.
// Usage: DIRECT_URL=... node scripts/import-questions.ts content/seed/question-bank.manual.json   (add --publish for development only)
import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { checkQuestionShape } from "../src/lib/quiz/engine.ts";

const files = process.argv.filter((a) => a.endsWith(".json")); const publish = process.argv.includes("--publish");
if (files.length === 0) { console.error("path to a question-bank JSON is required"); process.exit(1); }
if (publish && process.env.NODE_ENV === "production") { console.error("--publish is refused in production"); process.exit(1); }
if (!process.env.DIRECT_URL) { console.error("DIRECT_URL is required"); process.exit(1); }
const db = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });

async function main() {
  let made = 0, skipped = 0;
  const all = files.flatMap((f) => JSON.parse(readFileSync(f, "utf8")).questions as any[]);
  for (const q of all) {
    checkQuestionShape(q.type ?? "SINGLE_CHOICE", q.options.map((o: { isCorrect: boolean }) => o.isCorrect));
    if (!q.translations.en) throw new Error(`${q.code}: English text is required`);
    if (await db.question.findUnique({ where: { code: q.code } })) { skipped++; continue; }
    await db.$transaction(async (tx) => {
      const row = await tx.question.create({ data: { code: q.code, area: q.area, type: q.type ?? "SINGLE_CHOICE", difficulty: q.difficulty ?? 1, tags: q.tags ?? [], sourceRef: q.sourceRef, status: publish ? "PUBLISHED" : "DRAFT" } });
      for (const [n, o] of q.options.entries()) {
        const opt = await tx.questionOption.create({ data: { questionId: row.id, key: o.key, isCorrect: o.isCorrect, sortOrder: n } });
        for (const [lang, t] of Object.entries<any>(q.translations)) await tx.optionTranslation.create({ data: { optionId: opt.id, lang: lang as never, text: t.options[o.key] } });
      }
      for (const [lang, t] of Object.entries<any>(q.translations))
        await tx.questionTranslation.create({ data: { questionId: row.id, lang: lang as never, text: t.text, explanation: t.explanation ?? null, status: publish ? "REVIEWED" : lang === "en" ? "DRAFT" : "MACHINE" } });
    });
    made++;
  }
  console.log(`created ${made}, skipped ${skipped}`);
}
main().finally(() => db.$disconnect());
