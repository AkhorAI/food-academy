import { notFound } from "next/navigation";
import { requirePage } from "../../../../lib/page.ts";
import { getLessonEditor } from "../../../../modules/content/content-service.ts";
import { AppError } from "../../../../lib/errors.ts";
import { can } from "../../../../lib/rbac/permissions.ts";
import { LessonEditor, NewVersionButton } from "../../../../components/studio-client.tsx";
import { studioLabels } from "../../../../lib/i18n/studio-labels.ts";
import type { Block } from "../../../../lib/content/blocks.ts";
import Link from "next/link";

export const dynamic = "force-dynamic";
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ version?: string }> }) {
  const { id } = await params; const sp = await searchParams;
  const { ctx, lang } = await requirePage("studio");
  const d = await getLessonEditor(ctx, id, sp.version).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const l = studioLabels(lang); const cid = d.course.countryId;
  const latest = d.versions[0];
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {d.versions.map((v) => <Link key={v.id} href={`/studio/lessons/${id}?version=${v.id}`} className={`rounded border px-2 py-1 ${v.id === d.version.id ? "border-[var(--brand)] font-semibold" : "border-[var(--line)]"}`}>v{v.versionNo} · {v.status}</Link>)}
        {latest.status === "PUBLISHED" && can(ctx.grants, "content:write", { countryId: cid }) && <NewVersionButton l={l} csrf={ctx.csrf} lessonId={id} />}
      </div>
      <LessonEditor key={d.version.id} l={l} csrf={ctx.csrf} versionId={d.version.id} status={d.version.status} canEdit={d.canEdit}
        canReview={can(ctx.grants, "content:review", { countryId: cid })} canPublish={can(ctx.grants, "content:publish", { countryId: cid })}
        fallbackLang={d.course.fallbackLang} countryId={cid} coverage={d.coverage} reviewNote={d.version.reviewNote}
        translations={d.translations.map((t) => ({ lang: t.lang, title: t.title, blocks: t.blocks as unknown as Block[], status: t.status }))} />
    </>
  );
}
