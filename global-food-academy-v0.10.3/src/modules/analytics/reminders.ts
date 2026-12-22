import { withScope, type Tx } from "../../lib/db.ts";
import { weekKey } from "../../lib/analytics/analytics.ts";
import { effectiveStatus, type CStatus } from "../../lib/inspection/inspection.ts";

type NType = "CERTIFICATE_EXPIRING" | "TEST_DEADLINE" | "TRAINING_INCOMPLETE" | "AUDIT_FINDING";
const GLOBAL = { isGlobal: true, countryIds: [] as string[] };

/**
 * System job (run daily by cron, see scripts/run-reminders.ts). Creates in-app notifications:
 *  - certificate expiring in ≤ 30 days (once per certificate expiry date)
 *  - course due in ≤ 3 days (once per assignment)
 *  - course overdue (once per week per assignment)
 *  - corrective action overdue (once per week; to the assignee and the restaurant's directors)
 * It never changes learning or audit data. Safe to run twice: every item has a dedupe key.
 */
export async function runReminders(now = new Date()) {
  return withScope(GLOBAL, async (tx) => {
    const since = new Date(now.getTime() - 40 * 86400000);
    const existing = new Set<string>();
    for (const n of await tx.notification.findMany({ where: { createdAt: { gte: since }, type: { in: ["CERTIFICATE_EXPIRING", "TEST_DEADLINE", "TRAINING_INCOMPLETE", "AUDIT_FINDING"] } }, select: { userId: true, payload: true } }))
      { const k = (n.payload as { key?: string })?.key; if (k) existing.add(`${n.userId}|${k}`); }
    const out: { userId: string; type: NType; payload: object }[] = [];
    const add = (userId: string, type: NType, key: string, payload: object) => { const k = `${userId}|${key}`; if (existing.has(k)) return; existing.add(k); out.push({ userId, type, payload: { ...payload, key } }); };
    const wk = weekKey(now);

    for (const c of await tx.certificate.findMany({ where: { revokedAt: null, expiresAt: { gt: now, lte: new Date(now.getTime() + 30 * 86400000) } }, select: { id: true, userId: true, expiresAt: true } }))
      add(c.userId, "CERTIFICATE_EXPIRING", `cert:${c.id}:${c.expiresAt!.toISOString().slice(0, 10)}`, { kind: "certificate", certificateId: c.id, expiresAt: c.expiresAt });
    for (const a of await tx.assignment.findMany({ where: { status: { in: ["ASSIGNED", "IN_PROGRESS", "OVERDUE"] }, dueAt: { not: null } }, select: { id: true, userId: true, courseId: true, dueAt: true } })) {
      if (a.dueAt! < now) add(a.userId, "TRAINING_INCOMPLETE", `late:${a.id}:${wk}`, { kind: "overdue", assignmentId: a.id, courseId: a.courseId, dueAt: a.dueAt });
      else if (a.dueAt!.getTime() - now.getTime() <= 3 * 86400000) add(a.userId, "TEST_DEADLINE", `due:${a.id}`, { kind: "due-soon", assignmentId: a.id, courseId: a.courseId, dueAt: a.dueAt });
    }
    const dirs = await directorsByRestaurant(tx);
    for (const c of await tx.correctiveAction.findMany({ where: { status: { in: ["OPEN", "IN_PROGRESS"] }, dueAt: { lt: now } }, select: { id: true, restaurantId: true, assigneeId: true, dueAt: true, status: true } })) {
      if (effectiveStatus(c.status as CStatus, c.dueAt, now) !== "OVERDUE") continue;
      for (const u of new Set([...(c.assigneeId ? [c.assigneeId] : []), ...(dirs.get(c.restaurantId) ?? [])])) add(u, "AUDIT_FINDING", `ca:${c.id}:${wk}`, { kind: "corrective-overdue", correctiveId: c.id });
    }
    if (out.length) await tx.notification.createMany({ data: out.map((n) => ({ userId: n.userId, type: n.type, payload: n.payload })) });
    const count = (t: NType) => out.filter((n) => n.type === t).length;
    return { created: out.length, certificates: count("CERTIFICATE_EXPIRING"), dueSoon: count("TEST_DEADLINE"), overdue: count("TRAINING_INCOMPLETE"), corrective: count("AUDIT_FINDING") };
  });
}
async function directorsByRestaurant(tx: Tx) {
  const m = new Map<string, string[]>();
  for (const r of await tx.roleAssignment.findMany({ where: { role: "RESTAURANT_DIRECTOR", revokedAt: null, restaurantId: { not: null } }, select: { userId: true, restaurantId: true } }))
    m.set(r.restaurantId!, [...(m.get(r.restaurantId!) ?? []), r.userId]);
  return m;
}
