import { notFound } from "next/navigation";
import Link from "next/link";
import { requirePage } from "../../../../lib/page.ts";
import { getStandardEditor } from "../../../../modules/standards/standards-service.ts";
import { AppError } from "../../../../lib/errors.ts";
import { can } from "../../../../lib/rbac/permissions.ts";
import { LessonEditor } from "../../../../components/studio-client.tsx";
import { StandardMeta } from "../../../../components/standards-client.tsx";
import { studioLabels } from "../../../../lib/i18n/studio-labels.ts";

export const dynamic = "force-dynamic";
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ version?: string }> }) {
  const { id } = await params; const sp = await searchParams; const { ctx, lang, t } = await requirePage("studio");
  const d = await getStandardEditor(ctx, id, sp.version).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const l = studioLabels(lang); const cid = d.standard.countryId; const latest = d.versions[0];
  return (<>
    <h1 className="text-2xl font-bold">{d.standard.code}</h1>
    <div className="flex flex-wrap items-center gap-2 text-sm">{d.versions.map((v) => <Link key={v.id} href={`/studio/standards/${id}?version=${v.id}`} className={`rounded border px-2 py-1 ${v.id === d.version.id ? "border-[var(--brand)] font-semibold" : "border-[var(--line)]"}`}>v{v.versionNo} · {v.status}</Link>)}</div>
    <StandardMeta l={l} csrf={ctx.csrf} versionId={d.version.id} standardId={id} status={d.version.status} effectiveFrom={d.version.effectiveFrom ? new Date(d.version.effectiveFrom).toISOString() : null}
      canWrite={can(ctx.grants, "standard:write", { countryId: cid })} isLatestPublished={latest.status === "PUBLISHED"} />
    <LessonEditor key={d.version.id} base="/api/standards/versions" l={l} csrf={ctx.csrf} versionId={d.version.id} status={d.version.status} canEdit={d.canEdit}
      canReview={can(ctx.grants, "standard:approve", { countryId: cid })} canPublish={can(ctx.grants, "standard:approve", { countryId: cid })}
      fallbackLang="en" countryId={cid} coverage={d.coverage} reviewNote={d.reviewNote} translations={d.translations} />
    {d.history.length > 0 && <section><h2 className="font-semibold">{t("std.history")}</h2><ul className="text-sm text-[var(--muted)]">{d.history.map((h, i) => <li key={i}>{h.decision} · {h.by} · {new Date(h.at).toLocaleString()}{h.comment ? ` — ${h.comment}` : ""}</li>)}</ul></section>}
  </>);
}
