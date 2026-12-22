import { z } from "zod";
import { withScope } from "../../lib/db.ts";
import { AppError, forbidden } from "../../lib/errors.ts";
import { can } from "../../lib/rbac/permissions.ts";
import { restaurantWhere } from "../../lib/rbac/scope.ts";
import type { AuthContext } from "../../lib/security/session.ts";
import { certState, pct, rankRows, toCsv } from "../../lib/analytics/analytics.ts";
import { effectiveStatus, type CStatus } from "../../lib/inspection/inspection.ts";
import { skillsOf } from "../practical/practical-service.ts";

const id = z.string().min(8).max(64);
const gate = (ctx: AuthContext) => { if (ctx.gate !== "ok") throw new AppError("session_incomplete", 403); };
const DAYS = 90;
const filterSchema = z.object({ countryId: id.optional(), regionId: id.optional(), restaurantId: id.optional() });

/**
 * One row per restaurant the caller may analyse (`analytics:read` in that restaurant's scope).
 * Every figure is computed from stored records; a figure with no data is null, not 0.
 */
export async function restaurantMetrics(ctx: AuthContext, raw: unknown) {
  gate(ctx); const f = filterSchema.parse(raw ?? {});
  return withScope(ctx.scope, async (tx) => {
    const now = new Date(); const since = new Date(now.getTime() - DAYS * 86400000);
    const all = await tx.restaurant.findMany({ where: { ...restaurantWhere(ctx.grants), archivedAt: null, ...(f.countryId ? { countryId: f.countryId } : {}), ...(f.regionId ? { regionId: f.regionId } : {}), ...(f.restaurantId ? { id: f.restaurantId } : {}) },
      select: { id: true, code: true, name: true, regionId: true, countryId: true }, orderBy: { code: "asc" } });
    const rs = all.filter((r) => can(ctx.grants, "analytics:read", { countryId: r.countryId, regionId: r.regionId, restaurantId: r.id }));
    if (!rs.length) return { rows: [], totals: null, days: DAYS };
    const rid = rs.map((r) => r.id);
    const emps = await tx.employment.findMany({ where: { endedAt: null, restaurantId: { in: rid } }, select: { userId: true, restaurantId: true } });
    const restOf = new Map(emps.map((e) => [e.userId, e.restaurantId])); const uids = [...restOf.keys()];
    const by = () => new Map<string, Record<string, number>>();
    const acc = (m: Map<string, Record<string, number>>, rest: string, k: string, n = 1) => { const o = m.get(rest) ?? {}; o[k] = (o[k] ?? 0) + n; m.set(rest, o); };
    const A = by(), T = by(), C = by(), P = by(), I = by(), K = by();

    for (const g of await tx.assignment.groupBy({ by: ["userId", "status"], where: { userId: { in: uids }, status: { not: "CANCELLED" } }, _count: { _all: true } }))
      { const r = restOf.get(g.userId); if (r) { acc(A, r, "total", g._count._all); if (g.status === "COMPLETED") acc(A, r, "done", g._count._all); } }
    for (const g of await tx.assignment.groupBy({ by: ["userId"], where: { userId: { in: uids }, status: { in: ["ASSIGNED", "IN_PROGRESS", "OVERDUE"] }, dueAt: { lt: now } }, _count: { _all: true } }))
      { const r = restOf.get(g.userId); if (r) acc(A, r, "overdue", g._count._all); }
    for (const g of await tx.quizAttempt.groupBy({ by: ["userId", "passed"], where: { userId: { in: uids }, status: "SUBMITTED", submittedAt: { gte: since } }, _count: { _all: true } }))
      { const r = restOf.get(g.userId); if (r) { acc(T, r, "total", g._count._all); if (g.passed) acc(T, r, "passed", g._count._all); } }
    for (const c of await tx.certificate.findMany({ where: { userId: { in: uids } }, select: { userId: true, expiresAt: true, revokedAt: true } }))
      { const r = restOf.get(c.userId); if (r) acc(C, r, certState(c, now).toLowerCase()); }
    for (const g of await tx.practicalAssessment.groupBy({ by: ["restaurantId", "status"], where: { restaurantId: { in: rid }, status: { in: ["PASSED", "FAILED"] }, approvedAt: { gte: since } }, _count: { _all: true } }))
      { acc(P, g.restaurantId, "total", g._count._all); if (g.status === "PASSED") acc(P, g.restaurantId, "passed", g._count._all); }
    for (const x of await tx.inspection.findMany({ where: { restaurantId: { in: rid }, status: "COMPLETED", completedAt: { gte: since } }, select: { restaurantId: true, scorePct: true, passed: true } }))
      { acc(I, x.restaurantId, "n"); acc(I, x.restaurantId, "score", Number(x.scorePct ?? 0)); if (x.passed) acc(I, x.restaurantId, "passed"); }
    for (const c of await tx.correctiveAction.findMany({ where: { restaurantId: { in: rid }, status: { not: "VERIFIED" } }, select: { restaurantId: true, status: true, dueAt: true } }))
      { acc(K, c.restaurantId, "open"); if (effectiveStatus(c.status as CStatus, c.dueAt, now) === "OVERDUE") acc(K, c.restaurantId, "overdue"); }

    const rows = rs.map((r) => {
      const people = emps.filter((e) => e.restaurantId === r.id).length; const a = A.get(r.id) ?? {}, t = T.get(r.id) ?? {}, c = C.get(r.id) ?? {}, p = P.get(r.id) ?? {}, i = I.get(r.id) ?? {}, k = K.get(r.id) ?? {};
      return { id: r.id, code: r.code, name: r.name, people,
        training: { assigned: a.total ?? 0, completed: a.done ?? 0, overdue: a.overdue ?? 0, completionPct: pct(a.done ?? 0, a.total ?? 0) },
        tests: { attempts: t.total ?? 0, passPct: pct(t.passed ?? 0, t.total ?? 0) },
        certificates: { valid: c.valid ?? 0, expiring: c.expiring ?? 0, expired: c.expired ?? 0, revoked: c.revoked ?? 0 },
        practical: { assessed: p.total ?? 0, passPct: pct(p.passed ?? 0, p.total ?? 0) },
        inspections: { count: i.n ?? 0, avgScore: i.n ? Math.round((i.score / i.n) * 10) / 10 : null, passPct: pct(i.passed ?? 0, i.n ?? 0) },
        corrective: { open: k.open ?? 0, overdue: k.overdue ?? 0 } };
    });
    // ranking only where there is enough data to be fair
    const rTrain = rankRows(rows, (r) => r.training.completionPct, (r) => r.training.assigned);
    const rInsp = rankRows(rows, (r) => r.inspections.avgScore, (r) => r.inspections.count, 2);
    const ranked = rows.map((r, n) => ({ ...r, rankTraining: rTrain[n], rankInspection: rInsp[n] }));
    const sum = (f2: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + f2(r), 0);
    const totals = { restaurants: rows.length, people: sum((r) => r.people), assigned: sum((r) => r.training.assigned), completed: sum((r) => r.training.completed), overdue: sum((r) => r.training.overdue),
      completionPct: pct(sum((r) => r.training.completed), sum((r) => r.training.assigned)), certExpiring: sum((r) => r.certificates.expiring), certExpired: sum((r) => r.certificates.expired),
      correctiveOpen: sum((r) => r.corrective.open), correctiveOverdue: sum((r) => r.corrective.overdue) };
    return { rows: ranked, totals, days: DAYS };
  });
}

/** Manager's view of one employee: only people who work in a restaurant the caller may analyse (or the person themselves). */
export async function employeeDetail(ctx: AuthContext, userId: string) {
  gate(ctx); id.parse(userId);
  return withScope(ctx.scope, async (tx) => {
    const e = await tx.employment.findFirst({ where: { userId, endedAt: null }, include: { restaurant: { select: { code: true, regionId: true } }, user: { select: { fullName: true } }, position: { select: { nameEn: true } } } });
    const own = userId === ctx.user.id;
    if (!e || !(own || can(ctx.grants, "analytics:read", { countryId: e.countryId, regionId: e.restaurant.regionId, restaurantId: e.restaurantId }))) throw new AppError("not_found", 404);
    const now = new Date();
    const [asg, att, certs] = await Promise.all([
      tx.assignment.findMany({ where: { userId, status: { not: "CANCELLED" } }, orderBy: { createdAt: "desc" }, take: 100, include: { course: { select: { slug: true } } } }),
      tx.quizAttempt.findMany({ where: { userId, status: { in: ["SUBMITTED", "EXPIRED"] } }, orderBy: { startedAt: "desc" }, take: 50, include: { quiz: { select: { code: true } } } }),
      tx.certificate.findMany({ where: { userId }, orderBy: { issuedAt: "desc" }, take: 50, include: { course: { select: { slug: true } } } }),
    ]);
    return { fullName: e.user.fullName, position: e.position.nameEn, restaurant: e.restaurant.code,
      assignments: asg.map((a) => ({ course: a.course.slug, status: a.status !== "COMPLETED" && a.dueAt && a.dueAt < now ? "OVERDUE" : a.status, dueAt: a.dueAt, completedAt: a.completedAt })),
      attempts: att.map((a) => ({ quiz: a.quiz.code, no: a.attemptNo, status: a.status, scorePct: a.scorePct === null ? null : Number(a.scorePct), passed: a.passed, at: a.submittedAt ?? a.startedAt })),
      certificates: certs.map((c) => ({ number: c.number, course: c.course.slug, issuedAt: c.issuedAt, expiresAt: c.expiresAt, state: certState(c, now) })),
      practical: await skillsOf(ctx, userId) };
  });
}

/** People in the caller's scope who need attention now: overdue training and certificates that expire soon or already have. */
export async function attentionList(ctx: AuthContext) {
  gate(ctx);
  return withScope(ctx.scope, async (tx) => {
    const now = new Date();
    const rs = (await tx.restaurant.findMany({ where: { ...restaurantWhere(ctx.grants), archivedAt: null }, select: { id: true, code: true, regionId: true, countryId: true } }))
      .filter((r) => can(ctx.grants, "analytics:read", { countryId: r.countryId, regionId: r.regionId, restaurantId: r.id }));
    if (!rs.length) return [];
    const emps = await tx.employment.findMany({ where: { endedAt: null, restaurantId: { in: rs.map((r) => r.id) } }, include: { user: { select: { fullName: true } } } });
    const who = new Map(emps.map((e) => [e.userId, { name: e.user.fullName, restaurant: rs.find((r) => r.id === e.restaurantId)!.code }])); const uids = [...who.keys()];
    const out: { userId: string; name: string; restaurant: string; kind: "OVERDUE_TRAINING" | "CERT_EXPIRING" | "CERT_EXPIRED"; what: string; date: Date | null }[] = [];
    for (const a of await tx.assignment.findMany({ where: { userId: { in: uids }, status: { in: ["ASSIGNED", "IN_PROGRESS", "OVERDUE"] }, dueAt: { lt: now } }, include: { course: { select: { slug: true } } }, take: 500, orderBy: { dueAt: "asc" } }))
      out.push({ userId: a.userId, ...who.get(a.userId)!, kind: "OVERDUE_TRAINING", what: a.course.slug, date: a.dueAt });
    for (const c of await tx.certificate.findMany({ where: { userId: { in: uids }, revokedAt: null, expiresAt: { lt: new Date(now.getTime() + 30 * 86400000) } }, include: { course: { select: { slug: true } } }, take: 500, orderBy: { expiresAt: "asc" } }))
      out.push({ userId: c.userId, ...who.get(c.userId)!, kind: certState(c, now) === "EXPIRED" ? "CERT_EXPIRED" : "CERT_EXPIRING", what: c.course.slug, date: c.expiresAt });
    return out;
  });
}

/** CSV of the restaurant table, built on the server from the same scoped data (so it cannot contain more than the page shows). */
export async function metricsCsv(ctx: AuthContext, raw: unknown) {
  const d = await restaurantMetrics(ctx, raw);
  if (!d.rows.length) throw forbidden();
  return toCsv(["code", "name", "people", "assigned", "completed", "overdue", "completion_pct", "test_attempts", "test_pass_pct", "certs_valid", "certs_expiring", "certs_expired", "practical_assessed", "practical_pass_pct", "inspections", "inspection_avg", "corrective_open", "corrective_overdue"],
    d.rows.map((r) => [r.code, r.name, r.people, r.training.assigned, r.training.completed, r.training.overdue, r.training.completionPct, r.tests.attempts, r.tests.passPct, r.certificates.valid, r.certificates.expiring, r.certificates.expired, r.practical.assessed, r.practical.passPct, r.inspections.count, r.inspections.avgScore, r.corrective.open, r.corrective.overdue]));
}
