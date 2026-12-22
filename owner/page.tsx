import { requirePage } from "../../lib/page.ts";
import { ownerDashboard } from "../../modules/org/owner-service.ts";

export const dynamic = "force-dynamic";

export default async function Page() {
  const { ctx, t } = await requirePage("owner");
  const d = await ownerDashboard(ctx); // real counts from the database — no placeholders
  const cards: [string, number][] = [["dash.countries", d.countries], ["dash.regions", d.regions], ["dash.restaurants", d.restaurants], ["dash.users", d.users], ["dash.sessions", d.activeSessions], ["dash.findings", d.openFindings]];
  return (
    <>
      <h1 className="text-2xl font-bold">{t("dash.title")}</h1>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map(([k, v]) => <div key={k} className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-5"><p className="text-sm text-[var(--muted)]">{t(k as never)}</p><p className="mt-1 text-3xl font-extrabold">{v}</p></div>)}
      </div>
    </>
  );
}
