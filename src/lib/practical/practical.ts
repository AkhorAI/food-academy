import { AppError } from "../errors.ts";

export interface Criterion { id: string; maxScore: number; isCritical: boolean }
export interface CriterionInput { criterionId: string; score: number; note?: string }

/** Every criterion of the template must be answered exactly once, with an integer score in 0..maxScore. */
export function validateResults(criteria: Criterion[], input: CriterionInput[]): CriterionInput[] {
  const bad = () => new AppError("invalid_results", 400);
  const byId = new Map(criteria.map((c) => [c.id, c]));
  const seen = new Set<string>();
  for (const r of input) {
    const c = byId.get(r.criterionId);
    if (!c || seen.has(r.criterionId) || !Number.isInteger(r.score) || r.score < 0 || r.score > c.maxScore) throw bad();
    seen.add(r.criterionId);
  }
  if (seen.size !== criteria.length) throw bad();
  return input.map((r) => ({ criterionId: r.criterionId, score: r.score, note: r.note?.trim().slice(0, 500) || undefined }));
}

/**
 * Score = earned / possible. A CRITICAL criterion must get full marks, otherwise the whole assessment fails
 * regardless of the percentage (food-safety style "knock-out" rule). A normal criterion counts as passed at ≥ 50%.
 */
export function scorePractical(criteria: Criterion[], results: CriterionInput[], passPct: number) {
  const by = new Map(results.map((r) => [r.criterionId, r.score]));
  let earned = 0, total = 0; let criticalFailed = false;
  const perCriterion = criteria.map((c) => {
    const sc = by.get(c.id) ?? 0; earned += sc; total += c.maxScore;
    const ok = c.isCritical ? sc === c.maxScore : sc * 2 >= c.maxScore;
    if (c.isCritical && !ok) criticalFailed = true;
    return { criterionId: c.id, score: sc, passed: ok };
  });
  const pct = total ? Math.round((earned / total) * 10000) / 100 : 0;
  return { pct, criticalFailed, passed: !criticalFailed && pct >= passPct, perCriterion };
}

/** The trainer cannot be the employee, and the approver can be neither of them (four-eyes). */
export function checkRoles(a: { employeeId: string; trainerId: string; approverId?: string }) {
  if (a.trainerId === a.employeeId) throw new AppError("self_assessment", 403);
  if (a.approverId && (a.approverId === a.trainerId || a.approverId === a.employeeId)) throw new AppError("four_eyes", 403);
}

export type PStatus = "ASSIGNED" | "SUBMITTED" | "PASSED" | "FAILED" | "RETRAINING";
const NEXT: Record<PStatus, PStatus[]> = { ASSIGNED: ["SUBMITTED"], SUBMITTED: ["PASSED", "FAILED", "ASSIGNED"], PASSED: [], FAILED: ["RETRAINING"], RETRAINING: [] };
export function checkPracticalTransition(from: PStatus, to: PStatus) { if (!NEXT[from].includes(to)) throw new AppError("bad_transition", 409); }
