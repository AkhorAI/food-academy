// Validates question-bank JSON files without a database: shape rules, all languages complete, exactly the right options flagged.
import { readFileSync, readdirSync } from "node:fs";
import { checkQuestionShape } from "../src/lib/quiz/engine.ts";

let bad = 0, n = 0; const codes = new Set<string>();
for (const f of readdirSync(new URL("../content/seed/", import.meta.url)).filter((x) => x.startsWith("question-bank") && x.endsWith(".json"))) {
  const d = JSON.parse(readFileSync(new URL(`../content/seed/${f}`, import.meta.url), "utf8"));
  for (const q of d.questions) {
    n++; const err = (m: string) => { bad++; console.error(`${f} ${q.code}: ${m}`); };
    if (codes.has(q.code)) err("duplicate code"); codes.add(q.code);
    try { checkQuestionShape(q.type ?? "SINGLE_CHOICE", q.options.map((o: { isCorrect: boolean }) => o.isCorrect)); } catch { err("invalid shape"); }
    if (!q.translations?.en) err("missing en");
    for (const [lang, t] of Object.entries<any>(q.translations ?? {})) {
      if (!t.text?.trim()) err(`${lang}: empty text`);
      for (const o of q.options) if (!t.options?.[o.key]?.trim()) err(`${lang}: option ${o.key} missing`);
    }
  }
}
console.log(`questions ${n}, problems ${bad}`); process.exit(bad ? 1 : 0);
