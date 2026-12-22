import { requirePage } from "../../../../lib/page.ts";
import { ChecklistEditor, type CkData } from "../../../../components/inspection-client.tsx";
import { inspectionLabels } from "../../../../lib/i18n/inspection-labels.ts";

export const dynamic = "force-dynamic";
export default async function Page() {
  const { ctx, lang } = await requirePage("studio");
  const cid = ctx.scope.isGlobal ? null : ctx.scope.countryIds[0] ?? null;
  return <ChecklistEditor l={inspectionLabels(lang)} csrf={ctx.csrf} init={{ code: "", type: "DAILY", area: "GENERAL", passPct: 90, evidenceOnFail: true, countryId: cid, tr: {}, items: [{ maxScore: 1, severityIfFail: "MINOR", isMandatoryControl: false, texts: {} }] } satisfies CkData} canEdit canReview={false} canPublish={false} />;
}
