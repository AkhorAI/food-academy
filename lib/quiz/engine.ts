import { createHash } from "node:crypto";
import { AppError } from "../errors.ts";

export type QType = "SINGLE_CHOICE" | "MULTI_CHOICE" | "TRUE_FALSE";

// ───────── deterministic shuffle (seed is stored with the attempt so the order is reproducible) ─────────
function rng(seed: string) {
  let a = createHash("sha256").update(seed).digest().readUInt32LE(0);
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function shuffle<T>(arr: readonly T[], seed: string): T[] {
  const a = [...arr]; const r = rng(seed);
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export interface PlanQuestion { id: string; type: QType; weight: number; optionIds: string[] }
export interface PlanItem { questionId: string; position: number; optionOrder: string[] }

/** Chooses `count` questions (random subset when the bank is larger), orders them and orders each question's options. */
export function buildAttemptPlan(qs: PlanQuestion[], o: { seed: string; count?: number | null; shuffleQuestions: boolean; shuffleOptions: boolean }): PlanItem[] {
  if (qs.length === 0) throw new AppError("quiz_empty", 409);
  let pool = o.count && o.count < qs.length ? shuffle(qs, o.seed + ":pick").slice(0, o.count) : [...qs];
  if (o.shuffleQuestions) pool = shuffle(pool, o.seed + ":order");
  return pool.map((q, i) => ({
    questionId: q.id, position: i,
    // TRUE_FALSE keeps its natural order — "True/False" must not swap places.
    optionOrder: o.shuffleOptions && q.type !== "TRUE_FALSE" ? shuffle(q.optionIds, `${o.seed}:opt:${q.id}`) : [...q.optionIds],
  }));
}

// ───────── grading (server-only) ─────────
/** Exact match only: single/true-false need the one right option; multi-choice needs exactly the right set (no partial credit). */
export function gradeQuestion(correct: readonly string[], selected: readonly string[]): boolean {
  const c = new Set(correct), s = new Set(selected);
  if (s.size === 0 || s.size !== c.size) return false;
  for (const x of s) if (!c.has(x)) return false;
  return true;
}
export function scoreAttempt(items: { weight: number; correct: boolean }[]): { earned: number; total: number; pct: number } {
  const total = items.reduce((a, b) => a + b.weight, 0);
  const earned = items.reduce((a, b) => a + (b.correct ? b.weight : 0), 0);
  return { earned, total, pct: total ? Math.round((earned / total) * 10000) / 100 : 0 };
}
export const isPassed = (pct: number, passPct: number) => pct >= passPct;

/** Validates what a client may send as an answer: options must belong to the question, count must fit its type. */
export function validateSelection(type: QType, allowed: readonly string[], selected: readonly string[]): string[] {
  const uniq = [...new Set(selected)];
  if (uniq.some((x) => !allowed.includes(x))) throw new AppError("invalid_answer", 400);
  if (type !== "MULTI_CHOICE" && uniq.length > 1) throw new AppError("invalid_answer", 400);
  return uniq;
}

// ───────── time & attempts ─────────
export const GRACE_SEC = 5; // network slack when submitting right at the deadline
export const deadlineFor = (start: Date, limitSec: number | null | undefined) => (limitSec ? new Date(start.getTime() + limitSec * 1000) : null);
export const isExpired = (deadline: Date | null, now: Date) => !!deadline && now.getTime() > deadline.getTime() + GRACE_SEC * 1000;
export const secondsLeft = (deadline: Date | null, now: Date) => (deadline ? Math.max(0, Math.ceil((deadline.getTime() - now.getTime()) / 1000)) : null);

export function canStartAttempt(a: { maxAttempts: number | null; used: number; cooldownSec: number; lastSubmittedAt: Date | null; now: Date }): { ok: true } | { ok: false; reason: "no_attempts_left" | "cooldown"; retryAfterSec?: number } {
  if (a.maxAttempts !== null && a.used >= a.maxAttempts) return { ok: false, reason: "no_attempts_left" };
  if (a.cooldownSec > 0 && a.lastSubmittedAt) {
    const left = Math.ceil((a.lastSubmittedAt.getTime() + a.cooldownSec * 1000 - a.now.getTime()) / 1000);
    if (left > 0) return { ok: false, reason: "cooldown", retryAfterSec: left };
  }
  return { ok: true };
}

// ───────── question authoring rules ─────────
export function checkQuestionShape(type: QType, optionCorrect: boolean[]) {
  const n = optionCorrect.length, k = optionCorrect.filter(Boolean).length;
  const bad = () => new AppError("invalid_question", 400);
  if (type === "TRUE_FALSE") { if (n !== 2 || k !== 1) throw bad(); return; }
  if (n < 2 || n > 8) throw bad();
  if (type === "SINGLE_CHOICE" && k !== 1) throw bad();
  if (type === "MULTI_CHOICE" && (k < 2 || k >= n)) throw bad();
}

// ───────── analytics ─────────
/** Wrong-question analysis: per question, how often it was missed. Sorted worst first. */
export function missedQuestions(rows: { questionId: string; correct: boolean }[]): { questionId: string; seen: number; missed: number; missRate: number }[] {
  const m = new Map<string, { seen: number; missed: number }>();
  for (const r of rows) { const x = m.get(r.questionId) ?? { seen: 0, missed: 0 }; x.seen++; if (!r.correct) x.missed++; m.set(r.questionId, x); }
  return [...m].map(([questionId, v]) => ({ questionId, ...v, missRate: Math.round((v.missed / v.seen) * 100) / 100 })).filter((x) => x.missed > 0)
    .sort((a, b) => b.missRate - a.missRate || b.missed - a.missed);
}

// ───────── certificates ─────────
export const certificateNumber = (countryCode: string, year: number, seq: number) => `MT-${countryCode.toUpperCase()}-${year}-${String(seq).padStart(6, "0")}`;
export function addMonths(d: Date, m: number): Date { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() + m); return x; }
export type CertState = "VALID" | "EXPIRING" | "EXPIRED" | "REVOKED";
export function certState(c: { expiresAt: Date | null; revokedAt: Date | null }, now: Date, warnDays = 30): CertState {
  if (c.revokedAt) return "REVOKED";
  if (!c.expiresAt) return "VALID";
  if (c.expiresAt.getTime() <= now.getTime()) return "EXPIRED";
  return c.expiresAt.getTime() - now.getTime() <= warnDays * 86400_000 ? "EXPIRING" : "VALID";
}
