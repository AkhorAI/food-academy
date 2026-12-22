import { requirePage } from "../../../lib/page.ts";
import { listAuditLogs } from "../../../modules/org/owner-service.ts";
import { AuditViewer } from "../../../components/owner-client.tsx";

export const dynamic = "force-dynamic";

export default async function Page() {
  const { ctx, t } = await requirePage("owner");
  const first = await listAuditLogs(ctx, { limit: 50 });
  return (
    <>
      <h1 className="text-2xl font-bold">{t("audit.title")}</h1>
      <AuditViewer csrf={ctx.csrf} first={first.items} next={first.nextBefore}
        l={{ verify: t("audit.verify"), intact: t("audit.intact"), broken: t("audit.broken"), more: t("audit.more"), action: t("audit.action"), actor: t("audit.actor"), time: t("audit.time"), error: t("common.error") }} />
    </>
  );
}
