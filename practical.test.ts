import { test } from "node:test";
import assert from "node:assert/strict";
import { validateResults, scorePractical, checkRoles, checkPracticalTransition } from "../lib/practical/practical.ts";
import { currentVersion, upcomingVersion, supersede, ackStats } from "../lib/standards/standards.ts";

const C = [{ id: "a", maxScore: 2, isCritical: false }, { id: "b", maxScore: 2, isCritical: false }, { id: "c", maxScore: 1, isCritical: true }];

test("results must cover every criterion exactly once within range", () => {
  validateResults(C, [{ criterionId: "a", score: 2 }, { criterionId: "b", score: 0 }, { criterionId: "c", score: 1 }]);
  assert.throws(() => validateResults(C, [{ criterionId: "a", score: 2 }, { criterionId: "b", score: 2 }]), /invalid_results/);
  assert.throws(() => validateResults(C, [{ criterionId: "a", score: 3 }, { criterionId: "b", score: 2 }, { criterionId: "c", score: 1 }]), /invalid_results/);
  assert.throws(() => validateResults(C, [{ criterionId: "a", score: 1.5 }, { criterionId: "b", score: 2 }, { criterionId: "c", score: 1 }]), /invalid_results/);
  assert.throws(() => validateResults(C, [{ criterionId: "a", score: 1 }, { criterionId: "a", score: 1 }, { criterionId: "c", score: 1 }]), /invalid_results/);
  assert.throws(() => validateResults(C, [{ criterionId: "zzz", score: 1 }, { criterionId: "b", score: 1 }, { criterionId: "c", score: 1 }]), /invalid_results/);
});
test("score, pass mark and critical knock-out", () => {
  const full = scorePractical(C, [{ criterionId: "a", score: 2 }, { criterionId: "b", score: 2 }, { criterionId: "c", score: 1 }], 80);
  assert.deepEqual([full.pct, full.passed, full.criticalFailed], [100, true, false]);
  const edge = scorePractical(C, [{ criterionId: "a", score: 2 }, { criterionId: "b", score: 1 }, { criterionId: "c", score: 1 }], 80); // 4/5 = 80
  assert.equal(edge.pct, 80); assert.equal(edge.passed, true);
  const low = scorePractical(C, [{ criterionId: "a", score: 2 }, { criterionId: "b", score: 0 }, { criterionId: "c", score: 1 }], 80); // 3/5 = 60
  assert.equal(low.passed, false);
  const crit = scorePractical(C, [{ criterionId: "a", score: 2 }, { criterionId: "b", score: 2 }, { criterionId: "c", score: 0 }], 80); // 80% but critical failed
  assert.equal(crit.pct, 80); assert.equal(crit.criticalFailed, true); assert.equal(crit.passed, false);
  assert.equal(low.perCriterion.find((x) => x.criterionId === "b")!.passed, false);
});
test("trainer/approver separation and status machine", () => {
  assert.throws(() => checkRoles({ employeeId: "e", trainerId: "e" }), /self_assessment/);
  assert.throws(() => checkRoles({ employeeId: "e", trainerId: "t", approverId: "t" }), /four_eyes/);
  assert.throws(() => checkRoles({ employeeId: "e", trainerId: "t", approverId: "e" }), /four_eyes/);
  checkRoles({ employeeId: "e", trainerId: "t", approverId: "m" });
  checkPracticalTransition("ASSIGNED", "SUBMITTED"); checkPracticalTransition("SUBMITTED", "PASSED"); checkPracticalTransition("FAILED", "RETRAINING");
  assert.throws(() => checkPracticalTransition("ASSIGNED", "PASSED"), /bad_transition/);
  assert.throws(() => checkPracticalTransition("PASSED", "ASSIGNED"), /bad_transition/);
});
test("standards: current/upcoming version and superseding", () => {
  const d = (s: string) => new Date(s); const now = d("2026-06-01T00:00:00Z");
  const v = [
    { id: "1", versionNo: 1, status: "PUBLISHED", effectiveFrom: d("2025-01-01"), effectiveTo: d("2026-03-01") },
    { id: "2", versionNo: 2, status: "PUBLISHED", effectiveFrom: d("2026-03-01"), effectiveTo: null },
    { id: "3", versionNo: 3, status: "PUBLISHED", effectiveFrom: d("2026-09-01"), effectiveTo: null },
    { id: "4", versionNo: 4, status: "DRAFT", effectiveFrom: null, effectiveTo: null }];
  assert.equal(currentVersion(v, now)!.id, "2");
  assert.equal(upcomingVersion(v, now)!.id, "3");
  assert.equal(currentVersion(v, d("2025-06-01"))!.id, "1");
  assert.equal(currentVersion([v[3]], now), null);
  assert.equal(supersede(null, d("2026-09-01")).toISOString(), d("2026-09-01").toISOString());
  assert.deepEqual(ackStats(8, 6), { total: 8, acked: 6, pending: 2, pct: 75 });
  assert.equal(ackStats(0, 0).pct, 0);
});
