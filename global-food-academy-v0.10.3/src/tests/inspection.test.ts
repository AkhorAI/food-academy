import { test } from "node:test";
import assert from "node:assert/strict";
import { validateInspection, scoreInspection, dueAtFor, checkCorrectiveTransition, effectiveStatus, checkVerifier, type Item, type ResultInput } from "../lib/inspection/inspection.ts";

const items: Item[] = [
  { id: "a", maxScore: 1, severityIfFail: "MINOR", isMandatoryControl: false },
  { id: "b", maxScore: 1, severityIfFail: "MAJOR", isMandatoryControl: false },
  { id: "c", maxScore: 2, severityIfFail: "CRITICAL", isMandatoryControl: false },
  { id: "d", maxScore: 1, severityIfFail: "MAJOR", isMandatoryControl: true },
];
const R = (m: Record<string, "PASS" | "FAIL" | "NOT_APPLICABLE">): ResultInput[] => Object.entries(m).map(([itemId, result]) => ({ itemId, result, note: result === "FAIL" ? "reason" : undefined }));

test("validate: all items once, FAIL needs a note, not all N/A", () => {
  assert.ok(validateInspection(items, R({ a: "PASS", b: "PASS", c: "PASS", d: "PASS" })));
  assert.throws(() => validateInspection(items, R({ a: "PASS", b: "PASS", c: "PASS" })), { code: "invalid_results" });
  assert.throws(() => validateInspection(items, [...R({ a: "PASS", b: "PASS", c: "PASS" }), { itemId: "d", result: "FAIL" }]), { code: "invalid_results" });
  assert.throws(() => validateInspection(items, R({ a: "NOT_APPLICABLE", b: "NOT_APPLICABLE", c: "NOT_APPLICABLE", d: "NOT_APPLICABLE" })), { code: "invalid_results" });
  assert.throws(() => validateInspection(items, [...R({ a: "PASS", b: "PASS", c: "PASS", d: "PASS" }), { itemId: "a", result: "PASS" }]), { code: "invalid_results" });
});
test("score: N/A excluded; critical and mandatory failures knock out", () => {
  const ok = scoreInspection(items, R({ a: "PASS", b: "PASS", c: "PASS", d: "NOT_APPLICABLE" }), 90);
  assert.equal(ok.pct, 100); assert.equal(ok.passed, true);
  const minor = scoreInspection(items, R({ a: "FAIL", b: "PASS", c: "PASS", d: "PASS" }), 90); // 4/5 = 80
  assert.equal(minor.pct, 80); assert.equal(minor.passed, false); assert.equal(minor.failures.length, 1);
  const crit = scoreInspection(items, R({ a: "PASS", b: "PASS", c: "FAIL", d: "PASS" }), 10);
  assert.equal(crit.criticalFailed, true); assert.equal(crit.passed, false);
  const mand = scoreInspection(items, R({ a: "PASS", b: "PASS", c: "PASS", d: "FAIL" }), 10);
  assert.equal(mand.mandatoryFailed, true); assert.equal(mand.passed, false); // 4/5 = 80 ≥ 10 but still fails
});
test("corrective: deadlines by severity, transitions, derived overdue, verifier four-eyes", () => {
  const t0 = new Date("2026-01-01T00:00:00Z");
  assert.equal(dueAtFor("CRITICAL", t0).toISOString(), "2026-01-02T00:00:00.000Z");
  assert.equal(dueAtFor("MAJOR", t0).toISOString(), "2026-01-04T00:00:00.000Z");
  assert.equal(dueAtFor("MINOR", t0).toISOString(), "2026-01-08T00:00:00.000Z");
  assert.throws(() => checkCorrectiveTransition("OPEN", "VERIFIED"), { code: "bad_transition" });
  assert.throws(() => checkCorrectiveTransition("VERIFIED", "IN_PROGRESS"), { code: "bad_transition" });
  assert.doesNotThrow(() => checkCorrectiveTransition("RESOLVED", "IN_PROGRESS"));
  assert.equal(effectiveStatus("OPEN", t0, new Date("2026-01-02")), "OVERDUE");
  assert.equal(effectiveStatus("RESOLVED", t0, new Date("2026-01-02")), "RESOLVED");
  assert.equal(effectiveStatus("OPEN", null, new Date("2026-01-02")), "OPEN");
  assert.throws(() => checkVerifier({ verifierId: "x", resolverId: "x" }), { code: "four_eyes" });
  assert.throws(() => checkVerifier({ verifierId: "x", assigneeId: "x" }), { code: "four_eyes" });
  assert.doesNotThrow(() => checkVerifier({ verifierId: "v", resolverId: "r", assigneeId: "a" }));
});
