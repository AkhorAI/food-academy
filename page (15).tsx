import Link from "next/link";
import { requirePage } from "../../../lib/page.ts";
import { reviewQueue } from "../../../modules/content/content-service.ts";

export const dynamic = "force-dynamic";
export default async function Page() {
  const { ctx, t } = await requirePage("studio");
  const rows = await reviewQueue(ctx).catch(() => []);
  return (
    <>
      <h1 className="text-2xl font-bold">{t("studio.review")}</h1>
      {rows.length === 0 ? <p className="text-[var(--muted)]">{t("studio.empty")}</p> : (
        <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)]">
          {rows.map((r) => <li key={r.id}><Link className="flex items-center justify-between p-3 hover:bg-[var(--hover)]" href={`/studio/lessons/${r.lessonId}?version=${r.id}`}>
            <span>{r.translations[0]?.title ?? r.lesson.slug}<span className="ms-2 text-xs text-[var(--muted)]">{r.lesson.module.course.slug}</span></span>
            <span className="text-xs">v{r.versionNo} · {r.status}</span></Link></li>)}
        </ul>
      )}
    </>
  );
}
