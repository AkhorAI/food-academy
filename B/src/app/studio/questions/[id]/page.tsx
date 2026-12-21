import { notFound } from "next/navigation";
import { requirePage } from "../../../../lib/page.ts";
import { getQuestionEditor } from "../../../../modules/quiz/quiz-service.ts";
import { AppError } from "../../../../lib/errors.ts";
import { can } from "../../../../lib/rbac/permissions.ts";
import { QuestionEditor, type QData } from "../../../../components/question-editor.tsx";
import { studioLabels } from "../../../../lib/i18n/studio-labels.ts";

export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const { ctx, lang, t } = await requirePage("studio");
  const q = await getQuestionEditor(ctx, id).catch((e) => { if (e instanceof AppError && (e.status === 404 || e.status === 403)) notFound(); throw e; });
  const init: QData = { id: q.id, area: q.area, type: q.type, difficulty: q.difficulty, sourceRef: q.sourceRef ?? "", countryId: q.countryId, status: q.status,
    options: q.options.map((o) => ({ key: o.key, isCorrect: o.isCorrect })),
    tr: Object.fromEntries(q.translations.map((tr) => [tr.lang, { text: tr.text, explanation: tr.explanation ?? "", status: tr.status,
      options: Object.fromEntries(q.options.map((o) => [o.key, o.translations.find((x) => x.lang === tr.lang)?.text ?? ""])) }])) };
  return (<><h1 className="text-2xl font-bold">{q.code}</h1>
    <QuestionEditor key={q.updatedAt.toISOString()} l={studioLabels(lang)} csrf={ctx.csrf} init={init} canEdit={q.status === "DRAFT" && can(ctx.grants, "quiz:manage", { countryId: q.countryId })}
      canReview={can(ctx.grants, "content:review", { countryId: q.countryId })} canPublish={can(ctx.grants, "content:publish", { countryId: q.countryId })} /></>);
}
