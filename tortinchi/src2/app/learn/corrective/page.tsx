import Link from "next/link";
import { requirePage } from "../../../lib/page.ts";
import { listCorrective, restaurantPeople } from "../../../modules/inspection/inspection-service.ts";
import { CorrectiveButtons } from "../../../components/inspection-client.tsx";
import { inspectionLabels } from "../../../lib/i18n/inspection-labels.ts";

export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const sp = await searchParams; const { ctx, lang, t } = await requirePage("learn");
  const st = ["OPEN", "IN_PROGRESS", "RESOLVED", "VERIFIED", "OVERDUE"].includes(sp.status ?? "") ? sp.status : undefined;
  const items = await listCorrective(ctx, { status: st });
  const peopleBy = new Map<string, { id: string; label: string }[]>();
  for (const r of new Set(items.filter((c) => c.can.assign).map((c) => c.restaurantId))) peopleBy.set(r, await restaurantPeople(ctx, r).catch(() => []));
  const l = inspectionLabels(lang);
  return (<>
    <h1 className="text-2xl font-bold">{t("ca.title")}</h1>
    <div className="flex flex-wrap gap-2 text-sm"><Link className="underline" href="/learn/corrective">*</Link>{["OPEN", "IN_PROGRESS", "OVERDUE", "RESOLVED", "VERIFIED"].map((s) => <Link key={s} className={`underline ${st === s ? "font-bold" : ""}`} href={`/learn/corrective?status=${s}`}>{t(`ca.st.${s}` as never)}</Link>)}</div>
    <ul className="space-y-3">{items.length === 0 && <li className="text-[var(--muted)]">—</li>}
      {items.map((c) => <li key={c.id} className="rounded-xl border border-[var(--line)] bg-[var(--card)] p-3">
        <p className="font-medium">{c.description}</p>
        <p className="text-sm text-[var(--muted)]"><span className={c.status === "OVERDUE" ? "font-semibold text-red-600" : ""}>{t(`ca.st.${c.status}` as never)}</span> · {t(`sev.${c.severity}` as never)} · {t("ca.due")}: {c.dueAt ? new Date(c.dueAt).toLocaleDateString() : "—"} · {t("ca.assignee")}: {c.assignee ?? "—"} · <Link className="underline" href={`/learn/inspections/${c.inspectionId}`}>#</Link></p>
        {c.resolutionNote && <p className="text-sm">{c.resolutionNote}</p>}{c.reopenReason && c.status === "IN_PROGRESS" && <p className="text-sm text-amber-600">{c.reopenReason}</p>}
        <CorrectiveButtons l={l} csrf={ctx.csrf} id={c.id} can={c.can} people={peopleBy.get(c.restaurantId) ?? []} /></li>)}</ul>
  </>);
}
