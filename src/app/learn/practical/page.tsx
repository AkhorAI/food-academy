import Link from "next/link";
import { requirePage } from "../../../lib/page.ts";
import { practicalBoard, assignOptions } from "../../../modules/practical/practical-service.ts";
import { AssignForm } from "../../../components/practical-client.tsx";
import { studioLabels } from "../../../lib/i18n/studio-labels.ts";

export const dynamic = "force-dynamic";
type Row = { id: string; status: string; attemptNo: number; scorePct: number | null; employee?: string; title: string };
export default async function Page() {
  const { ctx, lang, t } = await requirePage("learn");
  const [b, o] = await Promise.all([practicalBoard(ctx), assignOptions(ctx)]);
  const list = (title: string, rows: Row[], showEmp: boolean) => rows.length === 0 ? null : (
    <section className="space-y-2"><h2 className="font-semibold">{title}</h2>
      <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)]">{rows.map((r) => <li key={r.id}><Link href={`/learn/practical/${r.id}`} className="flex justify-between gap-2 p-3 hover:bg-[var(--hover)]"><span>{showEmp && r.employee ? `${r.employee} · ` : ""}{r.title} #{r.attemptNo}</span><span className="text-xs text-[var(--muted)]">{t(`prac.st.${r.status}` as never)}{r.scorePct !== null ? ` · ${r.scorePct}%` : ""}</span></Link></li>)}</ul></section>);
  return (<>
    <h1 className="text-2xl font-bold">{t("prac.title")}</h1>
    {o.employees.length > 0 && o.templates.length > 0 && <section className="space-y-2"><h2 className="font-semibold">{t("prac.assign")}</h2><AssignForm l={studioLabels(lang)} csrf={ctx.csrf} employees={o.employees} templates={o.templates.map((x) => ({ id: x.id, title: x.title }))} /></section>}
    {list(t("prac.to_evaluate"), b.toEvaluate, true)}{list(t("prac.to_approve"), b.toApprove, true)}{list(t("prac.mine"), b.mine, false)}
  </>);
}
