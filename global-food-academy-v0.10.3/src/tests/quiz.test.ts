import { test } from "node:test";
import assert from "node:assert/strict";
import { shuffle, buildAttemptPlan, gradeQuestion, scoreAttempt, isPassed, validateSelection, deadlineFor, isExpired, secondsLeft, canStartAttempt, checkQuestionShape, missedQuestions, certificateNumber, certState, addMonths } from "../lib/quiz/engine.ts";

const Q = (id: string, type: any = "SINGLE_CHOICE") => ({ id, type, weight: 1, optionIds: [`${id}a`, `${id}b`, `${id}c`, `${id}d`] });

test("shuffle: deterministic per seed, different across seeds, keeps elements", () => {
  const a = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  assert.deepEqual(shuffle(a, "s1"), shuffle(a, "s1"));
  assert.notDeepEqual(shuffle(a, "s1"), shuffle(a, "s2"));
  assert.deepEqual([...shuffle(a, "s1")].sort((x, y) => x - y), a);
  assert.deepEqual(a, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]); // input not mutated
});
test("plan: order changes per attempt, subset size, true/false options keep order", () => {
  const qs = Array.from({ length: 20 }, (_, i) => Q(`q${i}`)); qs.push({ ...Q("tf", "TRUE_FALSE"), optionIds: ["tfT", "tfF"] });
  const p1 = buildAttemptPlan(qs, { seed: "att1", count: 10, shuffleQuestions: true, shuffleOptions: true });
  const p2 = buildAttemptPlan(qs, { seed: "att2", count: 10, shuffleQuestions: true, shuffleOptions: true });
  assert.equal(p1.length, 10);
  assert.notDeepEqual(p1.map((x) => x.questionId), p2.map((x) => x.questionId));
  assert.deepEqual(p1.map((x) => x.position), [...Array(10).keys()]);
  const full = buildAttemptPlan(qs, { seed: "x", shuffleQuestions: false, shuffleOptions: false });
  assert.deepEqual(full[0].optionOrder, qs[0].optionIds);
  const tf = buildAttemptPlan([Q("tf2", "TRUE_FALSE")].map((q) => ({ ...q, optionIds: ["T", "F"] })), { seed: "z", shuffleQuestions: true, shuffleOptions: true });
  assert.deepEqual(tf[0].optionOrder, ["T", "F"]);
  assert.throws(() => buildAttemptPlan([], { seed: "x", shuffleQuestions: true, shuffleOptions: true }), /quiz_empty/);
});
test("grading: exact match, no partial credit, empty is wrong", () => {
  assert.equal(gradeQuestion(["a"], ["a"]), true);
  assert.equal(gradeQuestion(["a"], ["b"]), false);
  assert.equal(gradeQuestion(["a", "b"], ["b", "a"]), true);
  assert.equal(gradeQuestion(["a", "b"], ["a"]), false);
  assert.equal(gradeQuestion(["a", "b"], ["a", "b", "c"]), false);
  assert.equal(gradeQuestion(["a"], []), false);
});
test("score and pass threshold (80%)", () => {
  const s = scoreAttempt([{ weight: 1, correct: true }, { weight: 1, correct: true }, { weight: 1, correct: true }, { weight: 1, correct: true }, { weight: 1, correct: false }]);
  assert.deepEqual(s, { earned: 4, total: 5, pct: 80 });
  assert.equal(isPassed(80, 80), true); assert.equal(isPassed(79.99, 80), false);
  assert.equal(scoreAttempt([]).pct, 0);
  assert.equal(scoreAttempt([{ weight: 3, correct: true }, { weight: 1, correct: false }]).pct, 75);
});
test("selection validation: foreign option ids and extra picks rejected", () => {
  assert.deepEqual(validateSelection("SINGLE_CHOICE", ["a", "b"], ["a"]), ["a"]);
  assert.throws(() => validateSelection("SINGLE_CHOICE", ["a", "b"], ["a", "b"]), /invalid_answer/);
  assert.throws(() => validateSelection("MULTI_CHOICE", ["a", "b"], ["z"]), /invalid_answer/);
  assert.deepEqual(validateSelection("MULTI_CHOICE", ["a", "b", "c"], ["a", "a", "c"]), ["a", "c"]);
});
test("time limit and deadline grace", () => {
  const t0 = new Date("2026-01-01T10:00:00Z"); const d = deadlineFor(t0, 600)!;
  assert.equal(deadlineFor(t0, null), null);
  assert.equal(isExpired(d, new Date(t0.getTime() + 604_000)), false); // inside 5 s grace
  assert.equal(isExpired(d, new Date(t0.getTime() + 606_000)), true);
  assert.equal(isExpired(null, t0), false);
  assert.equal(secondsLeft(d, new Date(t0.getTime() + 590_000)), 10);
});
test("attempt limits and cooldown", () => {
  const now = new Date("2026-01-01T10:00:00Z");
  assert.deepEqual(canStartAttempt({ maxAttempts: 3, used: 3, cooldownSec: 0, lastSubmittedAt: null, now }), { ok: false, reason: "no_attempts_left" });
  assert.equal(canStartAttempt({ maxAttempts: null, used: 99, cooldownSec: 0, lastSubmittedAt: null, now }).ok, true);
  const r = canStartAttempt({ maxAttempts: 3, used: 1, cooldownSec: 3600, lastSubmittedAt: new Date(now.getTime() - 600_000), now });
  assert.deepEqual(r, { ok: false, reason: "cooldown", retryAfterSec: 3000 });
});
test("question shape rules", () => {
  checkQuestionShape("SINGLE_CHOICE", [true, false, false]);
  assert.throws(() => checkQuestionShape("SINGLE_CHOICE", [true, true, false]));
  assert.throws(() => checkQuestionShape("SINGLE_CHOICE", [false, false]));
  checkQuestionShape("MULTI_CHOICE", [true, true, false]);
  assert.throws(() => checkQuestionShape("MULTI_CHOICE", [true, false, false]));
  assert.throws(() => checkQuestionShape("MULTI_CHOICE", [true, true]));
  checkQuestionShape("TRUE_FALSE", [true, false]);
  assert.throws(() => checkQuestionShape("TRUE_FALSE", [true, false, false]));
});
test("wrong-question analysis", () => {
  const r = missedQuestions([{ questionId: "a", correct: false }, { questionId: "a", correct: true }, { questionId: "b", correct: false }, { questionId: "c", correct: true }]);
  assert.deepEqual(r.map((x) => x.questionId), ["b", "a"]);
  assert.equal(r[1].missRate, 0.5);
});
test("certificates: number format, expiry states", () => {
  assert.equal(certificateNumber("uz", 2026, 42), "MT-UZ-2026-000042");
  const now = new Date("2026-06-01T00:00:00Z");
  assert.equal(certState({ expiresAt: null, revokedAt: null }, now), "VALID");
  assert.equal(certState({ expiresAt: addMonths(now, 12), revokedAt: null }, now), "VALID");
  assert.equal(certState({ expiresAt: new Date(now.getTime() + 10 * 86400_000), revokedAt: null }, now), "EXPIRING");
  assert.equal(certState({ expiresAt: new Date(now.getTime() - 1), revokedAt: null }, now), "EXPIRED");
  assert.equal(certState({ expiresAt: null, revokedAt: now }, now), "REVOKED");
});
