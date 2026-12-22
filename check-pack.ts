// Validates content/manual/pack.json with the SAME validator the server uses. No database needed.
import { readFileSync } from "node:fs";
import { validateBlocks, wordCount } from "../src/lib/content/blocks.ts";

const pack = JSON.parse(readFileSync(new URL("../content/manual/pack.json", import.meta.url), "utf8"));
let lessons = 0, words = 0, bad = 0, emptyUz = 0;
for (const c of pack.courses) for (const m of c.modules) for (const l of m.lessons) {
  lessons++;
  for (const lang of ["en", "uz"]) {
    try { const b = validateBlocks(l.blocks[lang], { allowEmpty: true }); if (lang === "en") words += wordCount(b); if (lang === "uz" && b.length === 0) emptyUz++; }
    catch (e) { bad++; console.error("INVALID", c.slug, l.slug, lang, (e as { details?: unknown }).details); }
  }
}
console.log(`courses ${pack.courses.length}, lessons ${lessons}, EN words ${words}, lessons without UZ ${emptyUz}, invalid ${bad}`);
process.exit(bad ? 1 : 0);
