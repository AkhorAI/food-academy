import { requirePage } from "../../../../lib/page.ts";
import { QuestionEditor, emptyQuestion } from "../../../../components/question-editor.tsx";
import { studioLabels } from "../../../../lib/i18n/studio-labels.ts";
import { can } from "../../../../lib/rbac/permissions.ts";

export default async function Page() {
  const { ctx, lang, t } = await requirePage("studio");
  const countryId = ctx.scope.isGlobal ? null : ctx.scope.countryIds[0] ?? null;
  return (<><h1 className="text-2xl font-bold">{t("studio.questions")}</h1>
    <QuestionEditor l={studioLabels(lang)} csrf={ctx.csrf} init={emptyQuestion(countryId)} canEdit={can(ctx.grants, "quiz:manage", { countryId })} canReview={false} canPublish={false} /></>);
}
