import Link from "next/link";
import { requirePage } from "../../lib/page.ts";
import { listCourses } from "../../modules/content/content-service.ts";
import { prisma } from "../../lib/db.ts";
import { can } from "../../lib/rbac/permissions.ts";
import { CourseCreate } from "../../components/studio-client.tsx";
import { studioLabels } from "../../lib/i18n/studio-labels.ts";

export const dynamic = "force-dynamic";
export default async function Page() {
  const { ctx, lang, t } = await requirePage("studio");
  const courses = await listCourses(ctx);
  const cs = await prisma.country.findMany({ where: ctx.scope.isGlobal ? {} : { id: { in: ctx.scope.countryIds } }, orderBy: { name: "asc" } });
  const options = [...(can(ctx.grants, "content:write", { countryId: null }) ? [{ id: null, label: "Global" }] : []),
    ...cs.filter((c) => can(ctx.grants, "content:write", { countryId: c.id })).map((c) => ({ id: c.id, label: c.name }))];
  return (
    <>
      <h1 className="text-2xl font-bold">{t("studio.title")}</h1>
      {options.length > 0 && <CourseCreate l={studioLabels(lang)} csrf={ctx.csrf} countries={options} />}
      {ctx.scope.isGlobal && <Link className="underline" href="/studio/programs">{t("studio.programs")}</Link>}
      {courses.length === 0 ? <p className="text-[var(--muted)]">{t("studio.empty")}</p> : (
        <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)]">
          {courses.map((c) => (
            <li key={c.id}><Link href={`/studio/courses/${c.id}`} className="flex items-center justify-between p-3 hover:bg-[var(--hover)]">
              <span>{c.translations.find((x) => x.lang === c.fallbackLang)?.title ?? c.slug}</span>
              <span className="text-xs text-[var(--muted)]">{c.status} · {c._count.modules}</span></Link></li>
          ))}
        </ul>
      )}
    </>
  );
}
