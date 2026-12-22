import Link from "next/link";
import { requirePage } from "../../../lib/page.ts";
import { listQuestions } from "../../../modules/quiz/quiz-service.ts";
import { btnCls } from "../../../components/ui.tsx";

export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams; const { ctx, t } = await requirePage("studio");
  const r = await listQuestions(ctx, sp).catch(() => ({ total: 0, page: 1, items: [] as Awaited<ReturnType<typeof listQuestions>>["items"] }));
  return (
    <>
      <div className="flex items-center justify-between"><h1 className="text-2xl font-bold">{t("studio.questions")} <span className="text-base font-normal text-[var(--muted)]">· {r.total}</span></h1>
        <Link className={btnCls} href="/studio/questions/new">{t("studio.create")}</Link></div>
      <form className="flex gap-2"><input name="q" defaultValue={sp.q ?? ""} placeholder="🔍" className="rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-2" />
        <select name="status" defaultValue={sp.status ?? ""} className="rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-2"><option value="">—</option>{["DRAFT", "IN_REVIEW", "APPROVED", "PUBLISHED", "ARCHIVED"].map((s) => <option key={s}>{s}</option>)}</select>
        <button className="rounded-lg border border-[var(--line)] px-3 py-2">OK</button></form>
      {r.items.length === 0 ? <p className="text-[var(--muted)]">{t("studio.empty")}</p> : (
        <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)]">
          {r.items.map((q) => <li key={q.id}><Link href={`/studio/questions/${q.id}`} className="flex items-center justify-between gap-3 p-3 hover:bg-[var(--hover)]">
            <span><code className="text-xs">{q.code}</code> {q.translations.find((x) => x.lang === "en")?.text ?? q.translations[0]?.text}</span><span className="shrink-0 text-xs text-[var(--muted)]">{q.area} · {q.status}</span></Link></li>)}
        </ul>)}
    </>
  );
}
