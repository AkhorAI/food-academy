import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePage } from "../../../../lib/page.ts";
import { getCourseTree } from "../../../../modules/content/content-service.ts";
import { AppError } from "../../../../lib/errors.ts";
import { can } from "../../../../lib/rbac/permissions.ts";
import { CourseActions, LessonAdd, SequentialToggle } from "../../../../components/studio-client.tsx";
import { studioLabels } from "../../../../lib/i18n/studio-labels.ts";

export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { ctx, lang } = await requirePage("studio");
  const c = await getCourseTree(ctx, id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const l = studioLabels(lang); const canWrite = can(ctx.grants, "content:write", { countryId: c.countryId });
  const flat = c.modules.flatMap((m) => m.lessons);
  return (
    <>
      <h1 className="text-2xl font-bold">{c.translations.find((x) => x.lang === c.fallbackLang)?.title ?? c.slug}</h1>
      {canWrite && <CourseActions l={l} csrf={ctx.csrf} courseId={c.id} status={c.status} />}
      {c.modules.map((m) => (
        <section key={m.id} className="space-y-2">
          <h2 className="text-lg font-semibold">{m.translations.find((x) => x.lang === c.fallbackLang)?.title ?? m.slug}</h2>
          <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)]">
            {m.lessons.map((ls) => {
              const v = ls.versions[0]; const prev = flat[flat.findIndex((x) => x.id === ls.id) - 1];
              return (
                <li key={ls.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <Link className="hover:underline" href={`/studio/lessons/${ls.id}`}>{v?.translations.find((x) => x.lang === c.fallbackLang)?.title ?? ls.slug}</Link>
                  <span className="flex items-center gap-3 text-xs text-[var(--muted)]">
                    {prev && canWrite && <SequentialToggle l={l} csrf={ctx.csrf} lessonId={ls.id} prevId={prev.id} on={ls.requires.some((r) => r.requiresLessonId === prev.id)} />}
                    v{v?.versionNo} · {v?.status}</span>
                </li>);
            })}
          </ul>
          {canWrite && <LessonAdd l={l} csrf={ctx.csrf} moduleId={m.id} />}
        </section>
      ))}
    </>
  );
}
