import { notFound } from "next/navigation";
import { requirePage } from "../../../../lib/page.ts";
import { getTemplateEditor } from "../../../../modules/practical/practical-service.ts";
import { AppError } from "../../../../lib/errors.ts";
import { can } from "../../../../lib/rbac/permissions.ts";
import { TemplateEditor } from "../../../../components/practical-client.tsx";
import { studioLabels } from "../../../../lib/i18n/studio-labels.ts";

export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const { ctx, lang } = await requirePage("studio");
  const d = await getTemplateEditor(ctx, id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const mgr = can(ctx.grants, "quiz:manage", { countryId: d.countryId });
  return <TemplateEditor key={d.id} l={studioLabels(lang)} csrf={ctx.csrf} canEdit={mgr && d.status === "DRAFT"} canReview={can(ctx.grants, "content:review", { countryId: d.countryId })} canPublish={can(ctx.grants, "content:publish", { countryId: d.countryId })}
    init={{ id: d.id, code: d.code, area: d.area, passPct: d.passPct, evidenceRequired: d.evidenceRequired, countryId: d.countryId, status: d.status,
      tr: Object.fromEntries(d.translations.map((x) => [x.lang, { title: x.title, instruction: x.instruction ?? "" }])),
      criteria: d.criteria.map((c) => ({ maxScore: c.maxScore, isCritical: c.isCritical, texts: Object.fromEntries(c.translations.map((x) => [x.lang, x.text])) })) }} />;
}
