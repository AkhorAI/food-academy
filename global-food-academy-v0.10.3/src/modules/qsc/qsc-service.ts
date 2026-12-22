import { withScope } from "../../lib/db.ts";
import { AppError } from "../../lib/errors.ts";
import type { AuthContext } from "../../lib/security/session.ts";

export const QSC_AREAS = ["QUALITY", "SERVICE", "CLEANLINESS"] as const;
const gate = (ctx: AuthContext) => { if (ctx.gate !== "ok") throw new AppError("session_incomplete", 403); };

/**
 * QSC view for the signed-in person: for each of Quality / Service / Cleanliness — theory (course progress),
 * test (best result) and practical (latest assessment) side by side. Nothing is estimated: no data → null.
 */
export async function qscOverview(ctx: AuthContext) {
  gate(ctx);
  return withScope(ctx.scope, async (tx) => {
    const emp = await tx.employment.findFirst({ where: { userId: ctx.user.id, endedAt: null } });
    const L = ctx.user.preferredLang;
    const out = [];
    for (const area of QSC_AREAS) {
      const as = await tx.assignment.findMany({ where: { userId: ctx.user.id, status: { not: "CANCELLED" }, course: { area, status: "PUBLISHED" } }, include: { course: { include: { translations: true } } } });
      const courses = [];
      for (const a of as) {
        const lessons = await tx.lesson.findMany({ where: { module: { courseId: a.courseId }, isMandatory: true, archivedAt: null, currentVersionId: { not: null } }, select: { id: true } });
        const done = lessons.length ? await tx.lessonProgress.count({ where: { userId: ctx.user.id, status: "COMPLETED", lessonId: { in: lessons.map((l) => l.id) } } }) : 0;
        const quizzes = await tx.quiz.findMany({ where: { courseId: a.courseId, status: "PUBLISHED" }, select: { id: true, code: true, passScorePct: true } });
        const tests = [];
        for (const q of quizzes) {
          const att = await tx.quizAttempt.findMany({ where: { quizId: q.id, userId: ctx.user.id, status: { in: ["SUBMITTED", "EXPIRED"] } }, select: { scorePct: true, passed: true } });
          tests.push({ code: q.code, attempts: att.length, bestPct: att.length ? Math.max(...att.map((x) => Number(x.scorePct ?? 0))) : null, passed: att.some((x) => x.passed) });
        }
        courses.push({ courseId: a.courseId, title: (a.course.translations.find((t) => t.lang === L) ?? a.course.translations.find((t) => t.lang === a.course.fallbackLang))?.title ?? a.course.slug, lessonsDone: done, lessonsTotal: lessons.length, tests });
      }
      const tpls = await tx.practicalTemplate.findMany({ where: { area, status: "PUBLISHED", AND: [{ OR: [{ countryId: null }, ...(emp ? [{ countryId: emp.countryId }] : [])] }, { OR: [{ positionId: null }, ...(emp ? [{ positionId: emp.positionId }] : [])] }] }, include: { translations: true } });
      const practical = [];
      for (const t of tpls) {
        const last = await tx.practicalAssessment.findFirst({ where: { employeeId: ctx.user.id, templateId: t.id }, orderBy: { attemptNo: "desc" } });
        practical.push({ code: t.code, title: (t.translations.find((x) => x.lang === L) ?? t.translations.find((x) => x.lang === "en") ?? t.translations[0])?.title ?? t.code, status: last?.status ?? null, scorePct: last?.scorePct == null ? null : Number(last.scorePct), assessmentId: last?.id ?? null });
      }
      out.push({ area, courses, practical });
    }
    return out;
  });
}
