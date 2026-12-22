import { notFound } from "next/navigation";
import { requirePage } from "../../../../../lib/page.ts";
import { employeeDetail } from "../../../../../modules/analytics/analytics-service.ts";
import { AppError } from "../../../../../lib/errors.ts";

export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const { ctx, t } = await requirePage("learn");
  const d = await employeeDetail(ctx, id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const dt = (x: Date | null) => (x ? new Date(x).toLocaleDateString() : "—");
  const Box = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="space-y-1"><h2 className="font-semibold">{title}</h2><ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)] text-sm">{children}</ul></section>;
  return (<>
    <div><h1 className="text-2xl font-bold">{d.fullName}</h1><p className="text-sm text-[var(--muted)]">{d.position} · {d.restaurant}</p></div>
    <Box title={t("learn.title")}>{d.assignments.length === 0 ? <li className="p-3">—</li> : d.assignments.map((a, i) => <li key={i} className="flex justify-between p-3"><span>{a.course}</span><span className={a.status === "OVERDUE" ? "text-red-600" : "text-[var(--muted)]"}>{a.status} · {dt(a.dueAt)}</span></li>)}</Box>
    <Box title={t("quiz.title")}>{d.attempts.length === 0 ? <li className="p-3">—</li> : d.attempts.map((a, i) => <li key={i} className="flex justify-between p-3"><span>{a.quiz} #{a.no}</span><span className={a.passed ? "text-green-600" : "text-red-600"}>{a.scorePct ?? "—"}% · {dt(a.at)}</span></li>)}</Box>
    <Box title={t("nav.results")}>{d.certificates.length === 0 ? <li className="p-3">—</li> : d.certificates.map((c) => <li key={c.number} className="flex justify-between p-3"><span>{c.number} · {c.course}</span><span className={c.state === "VALID" ? "text-green-600" : "text-amber-600"}>{c.state} · {dt(c.expiresAt)}</span></li>)}</Box>
    <Box title={t("prac.title")}>{d.practical.length === 0 ? <li className="p-3">—</li> : d.practical.map((p) => <li key={p.template} className="flex justify-between p-3"><span>{p.template}</span><span>{p.status} {p.scorePct ?? ""}%</span></li>)}</Box>
  </>);
}
