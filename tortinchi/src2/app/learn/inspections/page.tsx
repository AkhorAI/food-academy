import Link from "next/link";
import { requirePage } from "../../../lib/page.ts";
import { listInspections, inspectOptions } from "../../../modules/inspection/inspection-service.ts";
import { StartInspection } from "../../../components/inspection-client.tsx";
import { inspectionLabels } from "../../../lib/i18n/inspection-labels.ts";

export const dynamic = "force-dynamic";
export default async function Page() {
  const { ctx, lang, t } = await requirePage("learn");
  const [items, o] = await Promise.all([listInspections(ctx), inspectOptions(ctx)]);
  return (<>
    <h1 className="text-2xl font-bold">{t("insp.title")}</h1>
    <StartInspection l={inspectionLabels(lang)} csrf={ctx.csrf} restaurants={o.restaurants} templates={o.templates.map((x) => ({ id: x.id, title: x.title, countryId: x.countryId }))} />
    <section className="space-y-2"><h2 className="font-semibold">{t("insp.history")}</h2>
      <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)]">
        {items.length === 0 && <li className="p-3 text-[var(--muted)]">—</li>}
        {items.map((x) => <li key={x.id}><Link href={`/learn/inspections/${x.id}`} className="flex flex-wrap justify-between gap-2 p-3 hover:bg-[var(--hover)]"><span>{x.title} · {x.restaurant} <span className="text-xs text-[var(--muted)]">{x.inspector} · {new Date(x.startedAt).toLocaleDateString()}</span></span>
          <span className={`text-xs ${x.passed === true ? "text-green-600" : x.passed === false ? "text-red-600" : "text-[var(--muted)]"}`}>{x.status === "COMPLETED" ? `${x.scorePct}% · ${x.passed ? t("insp.passed") : t("insp.failed")}` : x.status === "IN_PROGRESS" ? t("insp.in_progress") : x.status}</span></Link></li>)}</ul></section>
  </>);
}
