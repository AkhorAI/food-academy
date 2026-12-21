import Link from "next/link";
import { requirePage } from "../../../../lib/page.ts";
import { can } from "../../../../lib/rbac/permissions.ts";
import { getRestaurantDetail } from "../../../../modules/org/org-service.ts";
import { RestaurantEditor } from "../../../../components/org-client.tsx";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { ctx, t } = await requirePage("org");
  const { restaurant: r, regions, history } = await getRestaurantDetail(ctx, id);
  const editable = can(ctx.grants, "restaurant:manage", { countryId: r.countryId, regionId: r.regionId, restaurantId: r.id });
  const movable = regions.filter((x) => can(ctx.grants, "restaurant:manage", { countryId: r.countryId, regionId: x.id })).map((x) => ({ id: x.id, name: x.name }));
  const l = { restore: t("org.restore"), archive: t("org.archive"), reason: t("common.reason"), confirm: t("common.yes"), error: t("common.error"), code: t("org.code"), region: t("org.region"), name: t("org.name"), opened: t("org.opened"), address: t("org.address"), save: t("org.save") };
  return (
    <>
      <p className="text-sm"><Link className="underline" href={`/org/countries/${r.countryId}`}>← {r.country.name}</Link></p>
      <h1 className="text-2xl font-bold"><span className="font-mono text-[var(--muted)]">{r.code}</span> {r.name}</h1>
      <p className="text-sm text-[var(--muted)]">{r.region.name} · {r._count.employments} {t("org.employees")} · {r.archivedAt ? t("org.archived") : t("org.active")}</p>
      {editable
        ? <RestaurantEditor l={l} csrf={ctx.csrf} regions={movable.length ? movable : [{ id: r.regionId, name: r.region.name }]} r={{ id: r.id, code: r.code, name: r.name, address: r.address, openedAt: r.openedAt?.toISOString().slice(0, 10) ?? null, regionId: r.regionId, archivedAt: r.archivedAt?.toISOString() ?? null }} />
        : <dl className="grid gap-2 text-sm sm:grid-cols-2"><div><dt className="text-[var(--muted)]">{t("org.address")}</dt><dd>{r.address ?? "—"}</dd></div><div><dt className="text-[var(--muted)]">{t("org.opened")}</dt><dd>{r.openedAt?.toISOString().slice(0, 10) ?? "—"}</dd></div></dl>}
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t("org.history")}</h2>
        <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--card)]"><table className="w-full text-sm"><tbody>
          {history.map((h) => <tr key={h.id} className="border-t border-[var(--line)] first:border-t-0"><td className="p-3 whitespace-nowrap">{new Date(h.createdAt).toLocaleString()}</td><td className="p-3">{h.actor ?? "—"}</td><td className="p-3 font-mono text-xs">{h.action}</td></tr>)}
        </tbody></table></div>
      </section>
    </>
  );
}
