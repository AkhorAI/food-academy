export type PState = "LOCKED" | "AVAILABLE" | "IN_PROGRESS" | "COMPLETED";
export interface LessonNode { id: string; isMandatory: boolean; requires: string[] }

/** Lesson is open when every REQUIRED prerequisite that is mandatory is COMPLETED. */
export function computeStates(lessons: LessonNode[], completed: Set<string>, started: Set<string> = new Set()): Map<string, PState> {
  const byId = new Map(lessons.map((l) => [l.id, l]));
  const out = new Map<string, PState>();
  for (const l of lessons) {
    if (completed.has(l.id)) { out.set(l.id, "COMPLETED"); continue; }
    const open = l.requires.every((r) => { const p = byId.get(r); return !p || !p.isMandatory || completed.has(r); });
    out.set(l.id, !open ? "LOCKED" : started.has(l.id) ? "IN_PROGRESS" : "AVAILABLE");
  }
  return out;
}

export function courseProgress(lessons: LessonNode[], completed: Set<string>) {
  const m = lessons.filter((l) => l.isMandatory);
  const done = m.filter((l) => completed.has(l.id)).length;
  return { total: m.length, done, percent: m.length ? Math.round((done / m.length) * 100) : 0, finished: m.length > 0 && done === m.length };
}

/** Would adding lessonId→requiresId create a cycle? edges: lessonId → its prerequisites. */
export function wouldCreateCycle(edges: Map<string, string[]>, lessonId: string, requiresId: string): boolean {
  if (lessonId === requiresId) return true;
  const seen = new Set<string>(); const st = [requiresId];
  while (st.length) {
    const c = st.pop()!;
    if (c === lessonId) return true;
    if (seen.has(c)) continue; seen.add(c);
    for (const n of edges.get(c) ?? []) st.push(n);
  }
  return false;
}

/** Minimum reading time before a lesson can be completed: ~ words at 400 wpm × 0.35, clamped 10..120 s. */
export function minSecondsFor(words: number, mediaCount = 0): number {
  const base = Math.round((words / 400) * 60 * 0.35);
  return Math.min(120, Math.max(10, base + mediaCount * 5));
}
export const canComplete = (secondsSpent: number, minSeconds: number) => secondsSpent >= minSeconds;

/** Heartbeat credit is capped by real elapsed time (+2 s tolerance) and 30 s per beat, so clients can't inflate it. */
export function creditSeconds(claimed: number, lastBeatAt: Date | null, now: Date): number {
  if (!lastBeatAt) return 0;
  const real = Math.floor((now.getTime() - lastBeatAt.getTime()) / 1000) + 2;
  return Math.max(0, Math.min(Math.floor(claimed), real, 30));
}
