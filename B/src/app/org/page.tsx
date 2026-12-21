import Link from "next/link";
import { requirePage } from "../../lib/page.ts";
import { getOrgTree } from "../../modules/org/org-service.ts";

export const dynamic = "force-dynamic";

export default async function Page() {
  const { ctx, t } = await requirePage("org");
  const tree = await getOrgTree(ctx);
  return (
    <>
      <h1 className="text-2xl font-bold">{t("org.title")}</h1>
      {tree.length === 0 && <p className="text-[var(--muted)]">{t("countries.empty")}</p>}
      <div className="space-y-4">
        {tree.map((c) => (
          <details key={c.id} open className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-4">
            <summary className="cursor-pointer text-lg font-semibold">
              <span className="font-mono text-[var(--muted)]">{c.code}</span> {c.name}
              {c.archivedAt && <span className="ms-2 text-xs text-[var(--muted)]">({t("org.archived")})</span>}
              {c.frozenAt && <span className="ms-2 text-xs font-bold text-red-600">❄</span>}
            </summary>
            <div className="mt-3 space-y-3 ps-4">
              <Link href={`/org/countries/${c.id}`} className="text-sm underline">{t("org.open")}</Link>
              {c.regions.length === 0 && <p className="text-sm text-[var(--muted)]">{t("org.none_regions")}</p>}
              {c.regions.map((r) => (
                <div key={r.id}>
                  <p className="font-medium">{r.name}{r.archivedAt && <span className="ms-2 text-xs text-[var(--muted)]">({t("org.archived")})</span>}</p>
                  <ul className="ms-4 list-disc text-sm">
                    {r.restaurants.map((x) => <li key={x.id}><Link className="hover:underline" href={`/org/restaurants/${x.id}`}><span className="font-mono">{x.code}</span> — {x.name}</Link>{x.archivedAt && <span className="ms-2 text-xs text-[var(--muted)]">({t("org.archived")})</span>}</li>)}
                    {r.restaurants.length === 0 && <li className="list-none text-[var(--muted)]">{t("org.none_restaurants")}</li>}
                  </ul>
                </div>
              ))}
            </div>
          </details>
        ))}
      </div>
    </>
  );
}
