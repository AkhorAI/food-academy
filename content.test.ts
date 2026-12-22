import { test } from "node:test";
import assert from "node:assert/strict";
import { validateBlocks, wordCount, mediaIdsOf, translationCoverage } from "../lib/content/blocks.ts";
import { checkTransition, publishCheck, resolveContentLang, isLearnerVisible } from "../lib/content/workflow.ts";
import { computeStates, courseProgress, wouldCreateCycle, minSecondsFor, creditSeconds } from "../lib/learning/progress.ts";
import { presign, checkUpload, sniffMime, safeFileName } from "../lib/storage/s3-presign.ts";
import { signToken, verifyToken } from "../lib/security/signed-token.ts";

test("blocks: whitelist, drop unknown fields, reject bad input", () => {
  const b = validateBlocks([{ type: "text", text: "<script>x</script>", evil: 1 }, { type: "image", mediaId: "abcdefgh12", alt: "" }]);
  assert.deepEqual(b[0], { type: "text", text: "<script>x</script>" }); // stays plain text; React renders it escaped
  assert.throws(() => validateBlocks([{ type: "html", text: "x" }]));
  assert.throws(() => validateBlocks([{ type: "image", mediaId: "../x", alt: "" }]));
  assert.throws(() => validateBlocks([]));
  assert.deepEqual(validateBlocks([], { allowEmpty: true }), []);
  assert.throws(() => validateBlocks([{ type: "callout", tone: "x", text: "a" }]));
});
test("blocks: counts, media ids, coverage", () => {
  const src = validateBlocks([{ type: "heading", text: "A b" }, { type: "text", text: "c d e" }, { type: "pdf", mediaId: "abcdefgh12" }]);
  assert.equal(wordCount(src), 5);
  assert.deepEqual(mediaIdsOf(src), ["abcdefgh12"]);
  assert.equal(translationCoverage(src, src.slice(0, 1)), 1 / 3);
});
test("workflow: four-eyes and legal transitions", () => {
  assert.throws(() => checkTransition({ from: "IN_REVIEW", to: "APPROVED", actorId: "u1", authorId: "u1" }), /four_eyes/);
  checkTransition({ from: "IN_REVIEW", to: "APPROVED", actorId: "u2", authorId: "u1" });
  assert.throws(() => checkTransition({ from: "DRAFT", to: "PUBLISHED", actorId: "u2", authorId: "u1" }), /bad_transition/);
  assert.throws(() => checkTransition({ from: "ARCHIVED", to: "DRAFT", actorId: "u2", authorId: null }));
});
test("workflow: publish needs reviewed fallback", () => {
  assert.throws(() => publishCheck([], "en"));
  assert.throws(() => publishCheck([{ lang: "en", status: "MACHINE", title: "t", blockCount: 2 }], "en"), /unreviewed/);
  publishCheck([{ lang: "en", status: "REVIEWED", title: "t", blockCount: 2 }], "en");
});
test("workflow: language fallback and machine visibility", () => {
  const trs = [{ lang: "en" as const, status: "APPROVED" as const }, { lang: "ru" as const, status: "MACHINE" as const }, { lang: "uz" as const, status: "REVIEWED" as const }];
  assert.equal(resolveContentLang(trs, { userLang: "ru", fallback: "en", allowMachine: false })!.tr.lang, "en");
  assert.equal(resolveContentLang(trs, { userLang: "ru", fallback: "en", allowMachine: true })!.tr.lang, "ru");
  assert.equal(resolveContentLang(trs, { userLang: "uz", fallback: "en", allowMachine: false })!.usedFallback, false);
  assert.equal(resolveContentLang(trs, { userLang: "ar", countryLang: "uz", fallback: "en", allowMachine: false })!.tr.lang, "uz");
  assert.equal(isLearnerVisible("DRAFT", true), false);
});
test("progress: sequential unlocking", () => {
  const ls = [{ id: "a", isMandatory: true, requires: [] }, { id: "b", isMandatory: true, requires: ["a"] }, { id: "c", isMandatory: false, requires: ["b"] }];
  let s = computeStates(ls, new Set());
  assert.deepEqual([s.get("a"), s.get("b"), s.get("c")], ["AVAILABLE", "LOCKED", "LOCKED"]);
  s = computeStates(ls, new Set(["a"]), new Set(["b"]));
  assert.deepEqual([s.get("a"), s.get("b"), s.get("c")], ["COMPLETED", "IN_PROGRESS", "LOCKED"]);
  assert.deepEqual(courseProgress(ls, new Set(["a"])), { total: 2, done: 1, percent: 50, finished: false });
});
test("progress: cycles, minimum time, heartbeat cap", () => {
  const e = new Map([["b", ["a"]], ["c", ["b"]]]);
  assert.equal(wouldCreateCycle(e, "a", "c"), true);
  assert.equal(wouldCreateCycle(e, "c", "a"), false);
  assert.equal(wouldCreateCycle(e, "a", "a"), true);
  assert.ok(minSecondsFor(0) >= 10 && minSecondsFor(100000) <= 120);
  const t0 = new Date("2026-01-01T00:00:00Z");
  assert.equal(creditSeconds(500, new Date(t0.getTime() - 10_000), t0), 12);
  assert.equal(creditSeconds(500, new Date(t0.getTime() - 3_600_000), t0), 30);
  assert.equal(creditSeconds(5, null, t0), 0);
});
test("s3: AWS official SigV4 presign vector", () => {
  const url = presign({ method: "GET", endpoint: "https://s3.amazonaws.com", bucket: "examplebucket", key: "test.txt", region: "us-east-1",
    accessKey: "AKIAIOSFODNN7EXAMPLE", secretKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", expires: 86400, now: new Date("2013-05-24T00:00:00Z"), pathStyle: false });
  assert.match(url, /X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404$/);
});
test("s3: upload policy, magic bytes, file names", () => {
  assert.equal(checkUpload("image/png", 1000, "a.png"), true);
  assert.equal(checkUpload("image/svg+xml", 1000, "a.svg"), false);
  assert.equal(checkUpload("image/png", 1000, "a.html"), false);
  assert.equal(checkUpload("image/png", 11e6, "a.png"), false);
  assert.equal(sniffMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0])), "image/png");
  assert.equal(sniffMime(new TextEncoder().encode("<html>")), null);
  assert.equal(safeFileName("../../.env"), "env");
  assert.equal(safeFileName("a&b#.png"), "a_b_.png");
});
test("signed token: roundtrip, tamper, expiry", () => {
  const t = signToken({ m: "x" }, "secret-secret-secret", 60, 1_000_000);
  assert.equal(verifyToken<any>(t, "secret-secret-secret", 1_000_000)!.m, "x");
  assert.equal(verifyToken(t, "other", 1_000_000), null);
  assert.equal(verifyToken(t, "secret-secret-secret", 1_000_000 + 61_000), null);
  assert.equal(verifyToken(t.replace(/^./, "A"), "secret-secret-secret", 1_000_000), null);
});
