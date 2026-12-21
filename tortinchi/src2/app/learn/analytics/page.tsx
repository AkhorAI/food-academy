import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePage, canUseAnalytics } from "../../../lib/page.ts";
import { restaurantMetrics, attentionList } from "../../../modules/analytics/analytics-service.ts";

export const dynamic = "force-dynamic";
const Cell = ({ v, suffix = "", empty }: { v: number | null; suffix?: string; empty: string }) => <span className={v === null ? "text-[var(--muted)]" : ""}>{v === null ? empty : `${v}${suffix}`}</span>;
export default async function Page() {
  const { ctx, t } = await requirePage("learn");
  if (!canUseAnalytics(ctx)) redirect("/learn");
  const [d, att] = await Promise.all([restaurantMetrics(ctx, {}), attentionList(ctx)]);
  const nd = t("an.no_data");
  return (<>
    <div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-2xl font-bold">{t("an.title")} <span className="text-sm font-normal text-[var(--muted)]">({t("an.window")})</span></h1>
      {d.rows.length > 0 && <a className="rounded-lg border border-[var(--line)] px-4 py-2 hover:bg-[var(--hover)]" href="/api/analytics/export">{t("an.export")}</a>}</div>
    {d.totals && <div className="grid gap-3 sm:grid-cols-4">{[[t("an.people"), d.totals.people], [t("an.completion"), d.totals.completionPct === null ? nd : `${d.totals.completionPct}%`], [t("an.overdue"), d.totals.overdue], [t("an.expiring"), d.totals.certExpiring]].map(([k, v]) =>
      <div key={String(k)} className="rounded-xl border border-[var(--line)] bg-[var(--card)] p-4"><p className="text-sm text-[var(--muted)]">{k}</p><p className="text-2xl font-bold">{v}</p></div>)}</div>}
    <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--card)]"><table className="w-full text-sm">
      <thead className="text-start text-[var(--muted)]"><tr>{["an.restaurant", "an.people", "an.completion", "an.overdue", "an.tests", "an.certs", "an.expiring", "an.practical", "an.inspections", "an.corrective"].map((k) => <th key={k} className="p-2 text-start">{t(k as never)}</th>)}<th className="p-2">{t("an.rank")}</th></tr></thead>
      <tbody>{d.rows.length === 0 && <tr><td className="p-3 text-[var(--muted)]" colSpan={11}>—</td></tr>}
        {d.rows.map((r) => <tr key={r.id} className="border-t border-[var(--line)]">
          <td className="p-2 font-medium">{r.code}</td><td className="p-2">{r.people}</td>
          <td className="p-2"><Cell v={r.training.completionPct} suffix="%" empty={nd} /></td><td className={`p-2 ${r.training.overdue ? "font-semibold text-red-600" : ""}`}>{r.training.overdue}</td>
          <td className="p-2"><Cell v={r.tests.passPct} suffix="%" empty={nd} /></td><td className="p-2">{r.certificates.valid}</td><td className="p-2">{r.certificates.expiring} / <span className={r.certificates.expired ? "text-red-600" : ""}>{r.certificates.expired}</span></td>
          <td className="p-2"><Cell v={r.practical.passPct} suffix="%" empty={nd} /></td><td className="p-2"><Cell v={r.inspections.avgScore} suffix="%" empty={nd} /></td>
          <td className="p-2">{r.corrective.open} / <span className={r.corrective.overdue ? "font-semibold text-red-600" : ""}>{r.corrective.overdue}</span></td>
          <td className="p-2 text-center" title={r.rankTraining === null ? t("an.small") : ""}>{r.rankTraining ?? "—"}</td></tr>)}</tbody></table></div>
    <section className="space-y-2"><h2 className="font-semibold">{t("an.attention")}</h2>
      <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)]">{att.length === 0 && <li className="p-3 text-[var(--muted)]">—</li>}
        {att.map((a, i) => <li key={i}><Link className="flex flex-wrap justify-between gap-2 p-3 hover:bg-[var(--hover)]" href={`/learn/analytics/employees/${a.userId}`}><span>{a.name} <span className="text-xs text-[var(--muted)]">{a.restaurant} · {a.what}</span></span><span className={`text-xs ${a.kind === "CERT_EXPIRING" ? "text-amber-600" : "text-red-600"}`}>{t(`an.kind.${a.kind}` as never)}{a.date ? ` · ${new Date(a.date).toLocaleDateString()}` : ""}</span></Link></li>)}</ul></section>
  </>);
}
