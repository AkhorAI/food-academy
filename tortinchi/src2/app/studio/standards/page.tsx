import Link from "next/link";
import { requirePage } from "../../../lib/page.ts";
import { listStandardsAdmin } from "../../../modules/standards/standards-service.ts";
import { prisma } from "../../../lib/db.ts";
import { can } from "../../../lib/rbac/permissions.ts";
import { StandardCreate } from "../../../components/standards-client.tsx";
import { studioLabels } from "../../../lib/i18n/studio-labels.ts";

export const dynamic = "force-dynamic";
export default async function Page() {
  const { ctx, lang, t } = await requirePage("studio");
  const items = await listStandardsAdmin(ctx);
  const cs = await prisma.country.findMany({ where: ctx.scope.isGlobal ? {} : { id: { in: ctx.scope.countryIds } }, orderBy: { name: "asc" } });
  const options = [...(can(ctx.grants, "standard:write", { countryId: null }) ? [{ id: null, label: "Global" }] : []), ...cs.filter((c) => can(ctx.grants, "standard:write", { countryId: c.id })).map((c) => ({ id: c.id, label: c.name }))];
  return (<><h1 className="text-2xl font-bold">{t("std.title")}</h1>
    {options.length > 0 && <StandardCreate l={studioLabels(lang)} csrf={ctx.csrf} countries={options} />}
    <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)]">{items.map((s) => <li key={s.id}><Link className="flex justify-between p-3 hover:bg-[var(--hover)]" href={`/studio/standards/${s.id}`}><span>{s.latest?.title ?? s.code} <span className="text-xs text-[var(--muted)]">{s.code}</span></span><span className="text-xs text-[var(--muted)]">{s.latest ? `v${s.latest.no} · ${s.latest.status}` : "—"}</span></Link></li>)}</ul></>);
}
