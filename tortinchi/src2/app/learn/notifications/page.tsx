import { requirePage } from "../../../lib/page.ts";
import { listNotifications } from "../../../modules/notifications/notifications-service.ts";
import { MarkAll } from "../../../components/notif-client.tsx";
import Link from "next/link";

export const dynamic = "force-dynamic";
export default async function Page() {
  const { ctx, t } = await requirePage("learn");
  const items = await listNotifications(ctx);
  const link = (p: Record<string, unknown>) => typeof p.assessmentId === "string" ? `/learn/practical/${p.assessmentId}` : typeof p.standardId === "string" ? `/learn/standards/${p.standardId}` : typeof p.inspectionId === "string" ? `/learn/inspections/${p.inspectionId}` : typeof p.correctiveId === "string" ? "/learn/corrective" : typeof p.certificateId === "string" ? "/learn/results" : typeof p.courseId === "string" ? `/learn/courses/${p.courseId}` : null;
  return (<>
    <div className="flex items-center justify-between"><h1 className="text-2xl font-bold">{t("notif.title")}</h1><MarkAll label={t("notif.mark_all")} csrf={ctx.csrf} error={t("common.error")} /></div>
    <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)]">
      {items.length === 0 && <li className="p-3 text-[var(--muted)]">—</li>}
      {items.map((n) => { const h = link(n.payload); const txt = t(`notif.${n.type}` as never); return <li key={n.id} className={`p-3 ${n.read ? "opacity-60" : "font-medium"}`}>{h ? <Link className="underline" href={h}>{txt}</Link> : txt}<span className="ms-2 text-xs text-[var(--muted)]">{new Date(n.createdAt).toLocaleString()}</span></li>; })}</ul>
  </>);
}
