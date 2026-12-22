import { notFound } from "next/navigation";
import { requirePage } from "../../../../lib/page.ts";
import { getStandardForReader, ackReport } from "../../../../modules/standards/standards-service.ts";
import { AppError } from "../../../../lib/errors.ts";
import { BlockView } from "../../../../components/block-view.tsx";
import { AckButton } from "../../../../components/standards-client.tsx";
import { studioLabels } from "../../../../lib/i18n/studio-labels.ts";

export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const { ctx, lang, t } = await requirePage("learn");
  const s = await getStandardForReader(ctx, id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const report = await ackReport(ctx, id).catch(() => null); // null when the role has no report access
  return (<>
    <div><h1 className="text-2xl font-bold">{s.title}</h1>
      <p className="text-sm text-[var(--muted)]">{s.code} · {t("std.version")} {s.versionNo}{s.effectiveFrom ? ` · ${t("std.effective")} ${new Date(s.effectiveFrom).toLocaleDateString()}` : ""} · {t("std.responsible")}: {s.responsible}</p></div>
    {s.upcoming && <p className="rounded-lg bg-amber-500/10 p-3 text-sm">{t("std.upcoming")} {s.upcoming.effectiveFrom ? new Date(s.upcoming.effectiveFrom).toLocaleDateString() : "—"} (v{s.upcoming.versionNo})</p>}
    <article dir={s.lang === "ar" ? "rtl" : "ltr"}><BlockView blocks={s.blocks} revealLabel="" /></article>
    {s.acknowledgedAt ? <p className="text-green-600">✓ {t("std.acked")} · {new Date(s.acknowledgedAt).toLocaleString()}</p> : <AckButton versionId={s.versionId} csrf={ctx.csrf} l={studioLabels(lang)} />}
    <section className="space-y-1"><h2 className="font-semibold">{t("std.history")}</h2><ul className="text-sm text-[var(--muted)]">{s.history.map((h) => <li key={h.versionNo}>v{h.versionNo} · {h.status}{h.effectiveFrom ? ` · ${new Date(h.effectiveFrom).toLocaleDateString()}` : ""}{h.effectiveTo ? ` → ${new Date(h.effectiveTo).toLocaleDateString()}` : ""}</li>)}</ul></section>
    {report && <section className="space-y-1"><h2 className="font-semibold">{t("std.report")} (v{report.versionNo})</h2>
      <table className="w-full text-sm"><tbody>{report.restaurants.map((r) => <tr key={r.code} className="border-t border-[var(--line)]"><td className="py-1">{r.code} {r.name}</td><td className="text-end">{JSON.stringify(Object.values(r).slice(2)).replace(/[\[\]"]/g, "")}</td></tr>)}</tbody></table></section>}
  </>);
}
