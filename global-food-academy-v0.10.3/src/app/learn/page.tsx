import Link from "next/link";
import { requirePage } from "../../lib/page.ts";
import { myCourses } from "../../modules/learning/learning-service.ts";

export const dynamic = "force-dynamic";
export default async function Page() {
  const { ctx, t } = await requirePage("learn");
  const items = await myCourses(ctx);
  return (
    <>
      <h1 className="text-2xl font-bold">{t("learn.title")}</h1>
      {items.length === 0 ? <p className="text-[var(--muted)]">{t("learn.empty")}</p> : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {items.map((c) => (
            <li key={c.courseId}><Link href={`/learn/courses/${c.courseId}`} className="block space-y-2 rounded-xl border border-[var(--line)] bg-[var(--card)] p-4 hover:bg-[var(--hover)]">
              <p className="font-semibold">{c.title}</p>
              <div className="h-2 overflow-hidden rounded bg-[var(--hover)]"><div className="h-full bg-[var(--brand)]" style={{ width: `${c.percent}%` }} /></div>
              <p className="text-xs text-[var(--muted)]">{t("learn.progress")}: {c.done}/{c.total} · {c.percent}%{c.dueAt ? ` · ${t("learn.due")}: ${new Date(c.dueAt).toLocaleDateString()}` : ""}</p>
            </Link></li>
          ))}
        </ul>
      )}
    </>
  );
}
