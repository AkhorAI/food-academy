import Link from "next/link";
import { requirePage } from "../../../lib/page.ts";
import { listTemplates } from "../../../modules/inspection/inspection-service.ts";

export const dynamic = "force-dynamic";
export default async function Page() {
  const { ctx, t } = await requirePage("studio");
  const items = await listTemplates(ctx);
  return (<><div className="flex items-center justify-between"><h1 className="text-2xl font-bold">{t("insp.title")}</h1><Link className="underline" href="/studio/checklists/new">+</Link></div>
    <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)]">{items.map((x) => <li key={x.id}><Link className="flex justify-between p-3 hover:bg-[var(--hover)]" href={`/studio/checklists/${x.id}`}><span>{x.title} <span className="text-xs text-[var(--muted)]">{x.code} · {t(`ctype.${x.type}` as never)}</span></span><span className="text-xs text-[var(--muted)]">{x.items} · {x.status}</span></Link></li>)}</ul></>);
}
