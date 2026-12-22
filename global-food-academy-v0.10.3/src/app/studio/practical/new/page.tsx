import { requirePage } from "../../../../lib/page.ts";
import { TemplateEditor, type TplData } from "../../../../components/practical-client.tsx";
import { studioLabels } from "../../../../lib/i18n/studio-labels.ts";

export const dynamic = "force-dynamic";
export default async function Page() {
  const { ctx, lang } = await requirePage("studio");
  const cid = ctx.scope.isGlobal ? null : ctx.scope.countryIds[0] ?? null;
  return <TemplateEditor l={studioLabels(lang)} csrf={ctx.csrf} init={{ code: "", area: "CLEANLINESS", passPct: 80, evidenceRequired: true, countryId: cid, tr: {}, criteria: [{ maxScore: 1, isCritical: false, texts: {} }] } satisfies TplData} canEdit canReview={false} canPublish={false} />;
}
