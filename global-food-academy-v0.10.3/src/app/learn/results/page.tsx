import Link from "next/link";
import { requirePage } from "../../../lib/page.ts";
import { myAttempts, myCertificates, myMistakes } from "../../../modules/quiz/quiz-service.ts";

export const dynamic = "force-dynamic";
export default async function Page() {
  const { ctx, t } = await requirePage("learn");
  const [certs, attempts, mistakes] = await Promise.all([myCertificates(ctx), myAttempts(ctx), myMistakes(ctx)]);
  const none = <p className="text-[var(--muted)]">{t("quiz.none")}</p>;
  return (
    <>
      <h1 className="text-2xl font-bold">{t("nav.results")}</h1>
      <section className="space-y-2"><h2 className="text-lg font-semibold">{t("cert.title")}</h2>
        {certs.length === 0 ? none : <ul className="grid gap-3 sm:grid-cols-2">{certs.map((c) => (
          <li key={c.id} className="space-y-1 rounded-xl border border-[var(--line)] bg-[var(--card)] p-4"><p className="font-semibold">{c.course}</p>
            <p className="text-sm">{t("cert.number")}: <code>{c.number}</code></p>
            <p className="text-sm">{c.expiresAt ? `${t("cert.expires")}: ${new Date(c.expiresAt).toLocaleDateString()}` : ""} <span className="rounded bg-[var(--hover)] px-2 py-0.5 text-xs">{t(`cert.${c.state}` as "cert.VALID")}</span></p></li>))}</ul>}
      </section>
      <section className="space-y-2"><h2 className="text-lg font-semibold">{t("quiz.history")}</h2>
        {attempts.length === 0 ? none : <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--card)]"><table className="w-full text-sm"><tbody>{attempts.map((a) => (
          <tr key={a.id} className="border-t border-[var(--line)] first:border-t-0"><td className="p-3"><Link className="hover:underline" href={`/learn/attempts/${a.id}`}>{a.quiz} · #{a.attemptNo}</Link></td>
            <td className="p-3">{a.scorePct === null ? a.status : `${a.scorePct}%`}</td><td className="p-3">{a.passed === null ? "" : a.passed ? t("quiz.passed") : t("quiz.failed")}</td>
            <td className="p-3 text-[var(--muted)]">{new Date(a.startedAt).toLocaleString()}</td></tr>))}</tbody></table></div>}
      </section>
      <section className="space-y-2"><h2 className="text-lg font-semibold">{t("quiz.mistakes")}</h2>
        {mistakes.length === 0 ? none : <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)]">{mistakes.map((m) => (
          <li key={m.questionId} className="flex justify-between gap-3 p-3"><span>{m.text}</span><span className="shrink-0 text-xs text-[var(--muted)]">{m.missed}/{m.seen} {t("quiz.missed")}</span></li>))}</ul>}
      </section>
    </>
  );
}
