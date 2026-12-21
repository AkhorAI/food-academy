import { requirePage } from "../../../lib/page.ts";
import { getFreezeOverview } from "../../../modules/org/owner-service.ts";
import { FreezePanel } from "../../../components/owner-client.tsx";

export const dynamic = "force-dynamic";

export default async function Page() {
  const { ctx, t } = await requirePage("owner");
  const o = await getFreezeOverview(ctx);
  return (
    <>
      <h1 className="text-2xl font-bold">{t("freeze.title")}</h1>
      <FreezePanel csrf={ctx.csrf} control={{ globalFreeze: o.control.globalFreeze, killSwitch: o.control.killSwitch }}
        countries={o.countries.map((c) => ({ id: c.id, name: c.name, code: c.code, frozen: !!c.frozenAt }))}
        l={{ reason: t("common.reason"), global: t("freeze.global"), kill: t("freeze.kill"), country: t("freeze.country"), on: t("freeze.on"), off: t("freeze.off"), enable: t("freeze.enable"), disable: t("freeze.disable"), error: t("common.error") }} />
    </>
  );
}
