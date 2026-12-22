// Content gate: every question must exist in all 7 languages and have exactly one correct option.
import { readFileSync } from "node:fs";
const LANGS = ["uz", "ru", "ko", "en", "tr", "kk", "ar"];
const bank = JSON.parse(readFileSync("content/seed/question-bank.pilot.json", "utf8"));
let errors = 0;
for (const q of bank.questions) {
  if (q.options.filter((o: any) => o.isCorrect).length !== 1) { console.error(q.code, "needs exactly 1 correct option"); errors++; }
  for (const l of LANGS) {
    const t = q.translations[l];
    if (!t?.text || ["A", "B", "C", "D"].some((k) => !t.options?.[k])) { console.error(q.code, "missing/incomplete", l); errors++; }
  }
}
console.log(errors ? `FAILED: ${errors} problem(s)` : `OK: ${bank.questions.length} questions x ${LANGS.length} languages`);
process.exit(errors ? 1 : 0);
