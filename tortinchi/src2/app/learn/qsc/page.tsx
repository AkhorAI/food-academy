import Link from "next/link";
import { requirePage } from "../../../lib/page.ts";
import { qscOverview } from "../../../modules/qsc/qsc-service.ts";

export const dynamic = "force-dynamic";
export default async function Page() {
  const { ctx, t } = await requirePage("learn");
  const areas = await qscOverview(ctx);
  return (<>
    <h1 className="text-2xl font-bold">{t("qsc.title")}</h1>
    <div className="grid gap-4 md:grid-cols-3">
      {areas.map((a) => (
        <section key={a.area} className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--card)] p-4">
          <h2 className="text-lg font-semibold">{t(`area.${a.area}` as never)}</h2>
          <div><p className="text-sm font-medium">{t("qsc.theory")}</p>
            {a.courses.length === 0 ? <p className="text-sm text-[var(--muted)]">—</p> : a.courses.map((c) => <p key={c.courseId} className="text-sm"><Link className="underline" href={`/learn/courses/${c.courseId}`}>{c.title}</Link> {c.lessonsDone}/{c.lessonsTotal}</p>)}</div>
          <div><p className="text-sm font-medium">{t("qsc.tests")}</p>
            {a.courses.flatMap((c) => c.tests).length === 0 ? <p className="text-sm text-[var(--muted)]">—</p> : a.courses.flatMap((c) => c.tests).map((x) => <p key={x.code} className="text-sm">{x.code}: {x.bestPct === null ? "—" : `${x.bestPct}%`} {x.passed ? "✓" : ""}</p>)}</div>
          <div><p className="text-sm font-medium">{t("qsc.practical")}</p>
            {a.practical.length === 0 ? <p className="text-sm text-[var(--muted)]">—</p> : a.practical.map((p) => <p key={p.code} className="text-sm">{p.assessmentId ? <Link className="underline" href={`/learn/practical/${p.assessmentId}`}>{p.title}</Link> : p.title}: {p.status ? t(`prac.st.${p.status}` as never) : "—"}{p.scorePct !== null ? ` · ${p.scorePct}%` : ""}</p>)}</div>
        </section>))}
    </div>
  </>);
}
