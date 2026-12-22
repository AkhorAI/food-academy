import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePage } from "../../../../lib/page.ts";
import { getCourseForLearner } from "../../../../modules/learning/learning-service.ts";
import { AppError } from "../../../../lib/errors.ts";
import { quizzesForCourse } from "../../../../modules/quiz/quiz-service.ts";
import { StartQuiz } from "../../../../components/quiz-player.tsx";

export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { ctx, t } = await requirePage("learn");
  const c = await getCourseForLearner(ctx, id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const quizzes = await quizzesForCourse(ctx, id);
  const ql = { error: t("common.error") };
  return (
    <>
      <h1 className="text-2xl font-bold">{c.title}</h1>
      <p className="text-sm text-[var(--muted)]">{t("learn.progress")}: {c.progress.done}/{c.progress.total} · {c.progress.percent}%</p>
      {c.modules.map((m) => (
        <section key={m.id} className="space-y-2">
          <h2 className="text-lg font-semibold">{m.title}</h2>
          <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)]">
            {m.lessons.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3 p-3">
                <span className={l.state === "LOCKED" ? "text-[var(--muted)]" : ""}>{l.state === "COMPLETED" ? "✓ " : l.state === "LOCKED" ? "🔒 " : ""}{l.title}</span>
                {l.state === "LOCKED" ? <span className="text-xs text-[var(--muted)]">{t("learn.locked")}</span>
                  : <Link href={`/learn/lessons/${l.id}`} className="rounded-lg border border-[var(--line)] px-3 py-1 text-sm hover:bg-[var(--hover)]">{l.state === "COMPLETED" ? t("learn.completed") : t("learn.open")}</Link>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {quizzes.length > 0 && (
        <section className="space-y-2"><h2 className="text-lg font-semibold">{t("quiz.title")}</h2>
          <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)]">
            {quizzes.map((q) => {
              const open = q.attempts.find((a) => a.status === "IN_PROGRESS"); const passed = q.attempts.some((a) => a.passed);
              return (
                <li key={q.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                  <span>{q.isFinalExam ? `${t("quiz.final")} · ` : ""}{q.code}<span className="ms-2 text-xs text-[var(--muted)]">{t("quiz.pass_score")}: {q.passScorePct}%{q.timeLimitSec ? ` · ${Math.round(q.timeLimitSec / 60)} min` : ""}{q.maxAttempts ? ` · ${t("quiz.attempts")}: ${q.attempts.length}/${q.maxAttempts}` : ""}</span></span>
                  {passed ? <span className="text-green-600">✓ {t("quiz.passed")}</span> : <StartQuiz quizId={q.id} csrf={ctx.csrf} l={ql} label={open ? t("quiz.continue") : q.attempts.length ? t("quiz.retake") : t("quiz.start")} />}
                </li>);
            })}
          </ul></section>)}
    </>
  );
}
