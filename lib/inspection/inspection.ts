import { AppError } from "../errors.ts";

export type Sev = "MINOR" | "MAJOR" | "CRITICAL";
export type IResult = "PASS" | "FAIL" | "NOT_APPLICABLE";
export interface Item { id: string; maxScore: number; severityIfFail: Sev; isMandatoryControl: boolean }
export interface ResultInput { itemId: string; result: IResult; note?: string; responsibleId?: string | null }

/** Every checklist item must be answered exactly once. A FAIL needs a short explanation. */
export function validateInspection(items: Item[], input: ResultInput[]): ResultInput[] {
  const bad = () => new AppError("invalid_results", 400);
  const ids = new Set(items.map((i) => i.id)); const seen = new Set<string>();
  for (const r of input) {
    if (!ids.has(r.itemId) || seen.has(r.itemId) || !["PASS", "FAIL", "NOT_APPLICABLE"].includes(r.result)) throw bad();
    if (r.result === "FAIL" && (r.note?.trim().length ?? 0) < 3) throw bad();
    seen.add(r.itemId);
  }
  if (seen.size !== items.length) throw bad();
  if (input.every((r) => r.result === "NOT_APPLICABLE")) throw bad(); // nothing was actually checked
  return input.map((r) => ({ ...r, note: r.note?.trim().slice(0, 500) || undefined }));
}

/**
 * PASS earns maxScore, FAIL earns 0, NOT_APPLICABLE is left out of the total.
 * The inspection passes only if: no mandatory control failed, no CRITICAL item failed and score ≥ passPct.
 */
export function scoreInspection(items: Item[], results: ResultInput[], passPct: number) {
  const by = new Map(results.map((r) => [r.itemId, r.result]));
  let earned = 0, total = 0, mandatoryFailed = false, criticalFailed = false; const failures: Item[] = [];
  for (const it of items) {
    const r = by.get(it.id); if (!r || r === "NOT_APPLICABLE") continue;
    total += it.maxScore;
    if (r === "PASS") earned += it.maxScore;
    else { failures.push(it); if (it.isMandatoryControl) mandatoryFailed = true; if (it.severityIfFail === "CRITICAL") criticalFailed = true; }
  }
  const pct = total ? Math.round((earned / total) * 10000) / 100 : 0;
  return { pct, mandatoryFailed, criticalFailed, failures, passed: total > 0 && !mandatoryFailed && !criticalFailed && pct >= passPct };
}

/** Deadline for fixing a finding, by severity. */
const DAYS: Record<Sev, number> = { CRITICAL: 1, MAJOR: 3, MINOR: 7 };
export const dueAtFor = (sev: Sev, from: Date) => new Date(from.getTime() + DAYS[sev] * 86400000);

export type CStatus = "OPEN" | "IN_PROGRESS" | "RESOLVED" | "VERIFIED" | "OVERDUE";
const NEXT: Record<CStatus, CStatus[]> = { OPEN: ["IN_PROGRESS"], IN_PROGRESS: ["RESOLVED"], RESOLVED: ["VERIFIED", "IN_PROGRESS"], VERIFIED: [], OVERDUE: ["IN_PROGRESS"] };
export function checkCorrectiveTransition(from: CStatus, to: CStatus) { if (!NEXT[from].includes(to)) throw new AppError("bad_transition", 409); }
/** OVERDUE is derived, never trusted from a stale column: open work past its deadline. */
export const effectiveStatus = (status: CStatus, dueAt: Date | null, now: Date): CStatus =>
  (status === "OPEN" || status === "IN_PROGRESS") && dueAt && dueAt < now ? "OVERDUE" : status;
/** The person who confirms a fix must be neither the one who fixed it nor the assignee. */
export function checkVerifier(a: { verifierId: string; resolverId?: string | null; assigneeId?: string | null }) {
  if (a.verifierId === a.resolverId || a.verifierId === a.assigneeId) throw new AppError("four_eyes", 403);
}
