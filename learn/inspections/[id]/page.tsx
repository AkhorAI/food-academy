import { notFound } from "next/navigation";
import { requirePage } from "../../../../lib/page.ts";
import { getInspection, restaurantPeople } from "../../../../modules/inspection/inspection-service.ts";
import { AppError } from "../../../../lib/errors.ts";
import { InspectForm } from "../../../../components/inspection-client.tsx";
import { inspectionLabels } from "../../../../lib/i18n/inspection-labels.ts";

export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const { ctx, lang, t } = await requirePage("learn");
  const x = await getInspection(ctx, id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const people = x.can.complete ? await restaurantPeople(ctx, x.restaurantId) : [];
  const l = inspectionLabels(lang);
  return (<>
    <div><h1 className="text-2xl font-bold">{x.title}</h1><p className="text-sm text-[var(--muted)]">{x.restaurant} · {x.inspector} · {new Date(x.startedAt).toLocaleString()}</p>
      {x.status === "COMPLETED" && <p className={`mt-1 font-semibold ${x.passed ? "text-green-600" : "text-red-600"}`}>{x.passed ? t("insp.passed") : t("insp.failed")} · {x.scorePct}% ({l["prac.pass_mark"]} {x.passPct}%)</p>}</div>
    {x.instruction && <p>{x.instruction}</p>}
    {x.can.complete ? <InspectForm l={l} csrf={ctx.csrf} inspectionId={x.id} countryId={x.countryId} evidenceOnFail={x.evidenceOnFail} people={people}
      items={x.items.map((i) => ({ id: i.id, text: i.text, guidance: i.guidance, severity: i.severity, mandatory: i.mandatory, maxScore: i.maxScore }))} /> : (
      <ol className="space-y-2">{x.items.map((i, n) => <li key={i.id} className="rounded-xl border border-[var(--line)] bg-[var(--card)] p-3">
        <p>{n + 1}. {i.text} {i.mandatory && <span className="text-xs text-red-600">({l["insp.mandatory"]})</span>}</p>
        <p className={`text-sm ${i.result === "FAIL" ? "text-red-600" : "text-[var(--muted)]"}`}>{i.result === "PASS" ? l["insp.pass"] : i.result === "FAIL" ? `${l["insp.fail"]} — ${i.note ?? ""}` : i.result === "NOT_APPLICABLE" ? l["insp.na"] : "—"}{i.corrective ? ` · ${t(`ca.st.${i.corrective.status}` as never)}` : ""}</p></li>)}</ol>)}
  </>);
}
