import { test } from "node:test";
import assert from "node:assert/strict";
import { MESSAGES } from "../lib/i18n/messages.ts";
import { LANGS, isRtl, resolveLang } from "../lib/i18n/config.ts";

test("every UI key exists in all 7 languages and is non-empty", () => {
  const keys = Object.keys(MESSAGES.en);
  for (const l of LANGS) {
    assert.deepEqual(Object.keys(MESSAGES[l]).sort(), [...keys].sort(), `key mismatch in ${l}`);
    for (const k of keys) assert.ok((MESSAGES[l] as Record<string, string>)[k].trim().length > 0, `${l}.${k} empty`);
  }
});
test("RTL + fallback chain", () => {
  assert.ok(isRtl("ar") && !isRtl("uz"));
  assert.equal(resolveLang({ ru: 1, en: 1 }, ["uz", "ru"]), "ru");
  assert.equal(resolveLang({ en: 1 }, ["kk"]), "en");
  assert.equal(resolveLang({}, ["kk"]), undefined);
});

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ERROR_KEYS } from "../lib/i18n/errors.ts";

test("every AppError code used in the source has a translated message", () => {
  const codes = new Set<string>();
  (function walk(d: string) {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) { if (!p.includes("tests")) walk(p); continue; }
      if (!/\.(ts|tsx)$/.test(p)) continue;
      for (const m of readFileSync(p, "utf8").matchAll(/AppError\("([a-z_]+)"/g)) codes.add(m[1]);
    }
  })("src");
  const missing = [...codes].filter((c) => !(c in ERROR_KEYS));
  assert.deepEqual(missing, [], `unmapped error codes: ${missing.join(", ")}`);
  assert.ok(codes.size > 25);
});
