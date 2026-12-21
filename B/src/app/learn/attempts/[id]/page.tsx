import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePage } from "../../../../lib/page.ts";
import { getAttempt } from "../../../../modules/quiz/quiz-service.ts";
import { AppError } from "../../../../lib/errors.ts";
import { QuizPlayer } from "../../../../components/quiz-player.tsx";

export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { ctx, t } = await requirePage("learn");
  const a = await getAttempt(ctx, id, { ip: null, userAgent: null }).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const l = { error: t("common.error"), timeLeft: t("quiz.time_left"), multiHint: t("quiz.multi_hint"), submit: t("quiz.submit"), confirm: t("quiz.confirm") };
  if (a.status === "IN_PROGRESS")
    return <><h1 className="text-2xl font-bold">{t("quiz.title")} · #{a.attemptNo}</h1>
      <QuizPlayer attemptId={a.id} secondsLeft={a.secondsLeft} csrf={ctx.csrf} l={l} questions={a.questions.map((q) => ({ id: q.id, type: q.type, text: q.text, options: q.options.map((o) => ({ id: o.id, text: o.text })), selected: q.selected }))} /></>;
  const ok = a.result?.passed;
  return (
    <>
      <h1 className="text-2xl font-bold">{t("quiz.result")} · #{a.attemptNo}</h1>
      <p className={`rounded-xl p-4 text-lg font-semibold ${ok ? "bg-green-500/10 text-green-600" : "bg-red-500/10 text-red-600"}`}>
        {ok ? t("quiz.passed") : t("quiz.failed")} — {a.result?.scorePct}% <span className="text-sm font-normal">({t("quiz.pass_score")}: {a.passScorePct}%)</span></p>
      <div className="flex gap-3 text-sm">{a.courseId && <Link className="underline" href={`/learn/courses/${a.courseId}`}>{t("learn.back")}</Link>}<Link className="underline" href="/learn/results">{t("nav.results")}</Link></div>
      <ol className="space-y-4">
        {a.questions.map((q, i) => (
          <li key={q.id} className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--card)] p-4">
            <p className="font-semibold">{i + 1}. {q.text} <span className={q.isCorrect ? "text-green-600" : "text-red-600"}>— {q.isCorrect ? t("quiz.correct") : t("quiz.wrong")}</span></p>
            <ul className="space-y-1">{q.options.map((o) => (
              <li key={o.id} className={`rounded p-2 ${(o as { isCorrect?: boolean }).isCorrect ? "bg-green-500/10" : q.selected.includes(o.id) ? "bg-red-500/10" : ""}`}>
                {q.selected.includes(o.id) ? "● " : "○ "}{o.text}{(o as { isCorrect?: boolean }).isCorrect ? ` ✓ (${t("quiz.right_answer")})` : ""}</li>))}</ul>
            {q.explanation && <p className="text-sm text-[var(--muted)]"><b>{t("quiz.explanation")}:</b> {q.explanation}</p>}
          </li>
        ))}
      </ol>
    </>
  );
}
