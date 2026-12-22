import Link from "next/link";
import { requirePage } from "../../../../lib/page.ts";
import { can } from "../../../../lib/rbac/permissions.ts";
import { getCountryDetail } from "../../../../modules/org/org-service.ts";
import { CountrySettings, RegionCreate, RegionRow, RestaurantCreate } from "../../../../components/org-client.tsx";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { ctx, t } = await requirePage("org");
  const { country, regions, restaurants } = await getCountryDetail(ctx, id);
  const l = {
    regionName: t("org.region_name"), regionCreate: t("org.region_create"), rename: t("org.rename"), restore: t("org.restore"), archive: t("org.archive"), save: t("org.save"),
    active: t("org.active"), archived: t("org.archived"), restaurants: t("org.restaurants"), reason: t("common.reason"), confirm: t("common.yes"), error: t("common.error"),
    region: t("org.region"), code: t("org.code"), name: t("org.name"), address: t("org.address"), opened: t("org.opened"), restaurantCreate: t("org.restaurant_create"),
    timezone: t("org.timezone"), languages: t("org.languages"), defaultLang: t("countries.language"),
  };
  const canRegions = can(ctx.grants, "region:manage", { countryId: id });
  const canSettings = can(ctx.grants, "country:manage", { countryId: id });
  const creatable = regions.filter((r) => !r.archivedAt && can(ctx.grants, "restaurant:manage", { countryId: id, regionId: r.id })).map((r) => ({ id: r.id, name: r.name }));
  return (
    <>
      <p className="text-sm"><Link className="underline" href="/org">← {t("nav.org")}</Link></p>
      <h1 className="text-2xl font-bold"><span className="font-mono text-[var(--muted)]">{country.code}</span> {country.name}</h1>
      {canSettings && (<section className="space-y-3"><h2 className="text-lg font-semibold">{t("org.country_settings")}</h2><CountrySettings l={l} csrf={ctx.csrf} c={{ id, name: country.name, defaultLang: country.defaultLang, enabledLangs: country.enabledLangs, timezone: country.timezone }} /></section>)}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t("org.regions")}</h2>
        {canRegions && !country.archivedAt && <RegionCreate l={l} csrf={ctx.csrf} countryId={id} />}
        {regions.length === 0 && <p className="text-[var(--muted)]">{t("org.none_regions")}</p>}
        <div className="space-y-2">{regions.map((r) => <RegionRow key={r.id} l={l} csrf={ctx.csrf} canManage={canRegions} region={{ id: r.id, name: r.name, archivedAt: r.archivedAt?.toISOString() ?? null, activeRestaurants: r._count.restaurants }} />)}</div>
      </section>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t("org.restaurants")}</h2>
        {creatable.length > 0 && !country.archivedAt && <RestaurantCreate l={l} csrf={ctx.csrf} regions={creatable} countryCode={country.code} />}
        {restaurants.length === 0 ? <p className="text-[var(--muted)]">{t("org.none_restaurants")}</p> : (
          <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--card)]">
            <table className="w-full text-sm"><tbody>{restaurants.map((x) => (
              <tr key={x.id} className="border-t border-[var(--line)] first:border-t-0">
                <td className="p-3 font-mono">{x.code}</td><td className="p-3 font-medium">{x.name}</td><td className="p-3 text-[var(--muted)]">{x.region.name}</td>
                <td className="p-3">{x._count.employments} {t("org.employees")}</td><td className="p-3">{x.archivedAt ? t("org.archived") : t("org.active")}</td>
                <td className="p-3"><Link className="underline" href={`/org/restaurants/${x.id}`}>{t("org.open")}</Link></td>
              </tr>))}</tbody></table>
          </div>
        )}
      </section>
    </>
  );
}
