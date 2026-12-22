import { requirePage } from "../../../lib/page.ts";
import { listPrograms } from "../../../modules/learning/learning-service.ts";
import { ProgramsMatrix } from "../../../components/studio-client.tsx";
import { positionLabel } from "../../../lib/i18n/labels.ts";
import { studioLabels } from "../../../lib/i18n/studio-labels.ts";

export const dynamic = "force-dynamic";
export default async function Page() {
  const { ctx, lang, t } = await requirePage("studio");
  const d = await listPrograms(ctx);
  return (
    <>
      <h1 className="text-2xl font-bold">{t("studio.programs")}</h1>
      <ProgramsMatrix l={studioLabels(lang)} csrf={ctx.csrf} positions={d.positions.map((p) => ({ id: p.id, label: positionLabel(lang, p.code, p.nameEn) }))}
        courses={d.courses} selected={d.templates.map((x) => `${x.positionId}:${x.courseId}`)} />
    </>
  );
}
