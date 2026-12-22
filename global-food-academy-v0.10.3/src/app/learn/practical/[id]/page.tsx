import { notFound } from "next/navigation";
import { requirePage } from "../../../../lib/page.ts";
import { getAssessment } from "../../../../modules/practical/practical-service.ts";
import { AppError } from "../../../../lib/errors.ts";
import { EvaluateForm, DecideForm, RetrainButton } from "../../../../components/practical-client.tsx";
import { studioLabels } from "../../../../lib/i18n/studio-labels.ts";
import { prisma } from "../../../../lib/db.ts";

export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; const { ctx, lang, t } = await requirePage("learn");
  const a = await getAssessment(ctx, id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const l = studioLabels(lang);
  const country = a.can.evaluate ? (await prisma.practicalAssessment.findUnique({ where: { id }, select: { countryId: true } }))?.countryId ?? null : null;
  return (<>
    <div><h1 className="text-2xl font-bold">{a.title} <span className="text-base font-normal text-[var(--muted)]">#{a.attemptNo}</span></h1>
      <p className="text-sm text-[var(--muted)]">{a.employee} · {a.restaurant} · {a.trainer} · {t(`prac.st.${a.status}` as never)}{a.scorePct !== null ? ` · ${a.scorePct}% (${l.passMark} ${a.passPct}%)` : ""}</p></div>
    {a.instruction && <p>{a.instruction}</p>}
    {a.reviewComment && <p className="rounded-lg bg-amber-500/10 p-3 text-sm">{a.reviewComment}</p>}
    {a.can.evaluate ? <EvaluateForm l={l} csrf={ctx.csrf} assessmentId={id} countryId={country} hasEvidence={a.evidence.length > 0} evidenceRequired={a.evidenceRequired}
        criteria={a.criteria.map((c) => ({ id: c.id, text: c.text, maxScore: c.maxScore, isCritical: c.isCritical, score: c.score, note: c.note }))} /> : (
      <ol className="space-y-2">{a.criteria.map((c, i) => <li key={c.id} className="rounded-xl border border-[var(--line)] bg-[var(--card)] p-3"><p>{i + 1}. {c.text} {c.isCritical && <span className="text-xs text-red-600">({l.critical})</span>}</p>
        <p className="text-sm text-[var(--muted)]">{c.score === null ? "—" : `${c.score}/${c.maxScore}`} {c.passed === null ? "" : c.passed ? "✓" : "✗"} {c.note ?? ""}</p></li>)}</ol>)}
    {a.comment && <p className="text-sm">{a.comment}</p>}
    {a.can.decide && <DecideForm l={l} csrf={ctx.csrf} assessmentId={id} />}
    {a.can.retrain && <RetrainButton l={l} csrf={ctx.csrf} assessmentId={id} />}
  </>);
}
