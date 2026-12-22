import { notFound } from "next/navigation";
import { requirePage } from "../../../../lib/page.ts";
import { getQuizEditor } from "../../../../modules/quiz/quiz-service.ts";
import { AppError } from "../../../../lib/errors.ts";
import { QuizQuestions } from "../../../../components/question-editor.tsx";
import { studioLabels } from "../../../../lib/i18n/studio-labels.ts";

export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const { ctx, lang, t } = await requirePage("studio");
  const d = await getQuizEditor(ctx, id).catch((e) => { if (e instanceof AppError && (e.status === 404 || e.status === 403)) notFound(); throw e; });
  return (<><h1 className="text-2xl font-bold">{d.quiz.code} <span className="text-base font-normal text-[var(--muted)]">· {d.quiz.status} · {t("quiz.pass_score")} {d.quiz.passScorePct}%</span></h1>
    <h2 className="text-lg font-semibold">{t("studio.q_pick")}</h2>
    <QuizQuestions l={studioLabels(lang)} csrf={ctx.csrf} quizId={id} status={d.quiz.status} candidates={d.candidates} selected={d.selected} /></>);
}
