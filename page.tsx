import { notFound } from "next/navigation";
import { requirePage } from "../../../../lib/page.ts";
import { getTemplateEditor } from "../../../../modules/inspection/inspection-service.ts";
import { AppError } from "../../../../lib/errors.ts";
import { can } from "../../../../lib/rbac/permissions.ts";
import { ChecklistEditor } from "../../../../components/inspection-client.tsx";
import { inspectionLabels } from "../../../../lib/i18n/inspection-labels.ts";

export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const { ctx, lang } = await requirePage("studio");
  const d = await getTemplateEditor(ctx, id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const c = { countryId: d.countryId };
  return <ChecklistEditor key={d.id} l={inspectionLabels(lang)} csrf={ctx.csrf} canEdit={d.status === "DRAFT" && can(ctx.grants, "standard:write", c)} canReview={can(ctx.grants, "standard:approve", c)} canPublish={can(ctx.grants, "standard:approve", c)}
    init={{ id: d.id, code: d.code, type: d.type, area: d.area, passPct: d.passPct, evidenceOnFail: d.evidenceOnFail, countryId: d.countryId, status: d.status,
      tr: Object.fromEntries(d.translations.map((x) => [x.lang, { title: x.title, instruction: x.instruction ?? "" }])),
      items: d.items.map((i) => ({ maxScore: i.maxScore, severityIfFail: i.severityIfFail, isMandatoryControl: i.isMandatoryControl, texts: Object.fromEntries(i.translations.map((x) => [x.lang, x.text])) })) }} />;
}
