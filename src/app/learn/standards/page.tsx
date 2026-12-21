import Link from "next/link";
import { requirePage } from "../../../lib/page.ts";
import { listStandards } from "../../../modules/standards/standards-service.ts";

export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string; type?: string }> }) {
  const sp = await searchParams; const { ctx, t } = await requirePage("learn");
  const items = await listStandards(ctx, { q: sp.q, type: sp.type });
  return (<>
    <h1 className="text-2xl font-bold">{t("std.title")}</h1>
    <form className="flex gap-2"><input name="q" defaultValue={sp.q ?? ""} className="w-full max-w-sm rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-2" /><button className="rounded-lg border border-[var(--line)] px-4 py-2">OK</button></form>
    {items.length === 0 ? <p className="text-[var(--muted)]">—</p> : <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)]">
      {items.map((s) => <li key={s.id}><Link href={`/learn/standards/${s.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3 hover:bg-[var(--hover)]">
        <span><span className="font-medium">{s.title}</span> <span className="text-xs text-[var(--muted)]">{s.code} · {t(`type.${s.type}` as never)} · v{s.versionNo}</span></span>
        <span className={`text-xs ${s.acknowledged ? "text-green-600" : "text-amber-600"}`}>{s.acknowledged ? t("std.acked") : t("std.pending")}{s.upcoming ? " · ⏳" : ""}</span></Link></li>)}</ul>}
  </>);
}
