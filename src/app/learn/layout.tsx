import type { ReactNode } from "react";
import { requirePage, canUseOrg, canUseStudio, canUseAnalytics } from "../../lib/page.ts";
import { AppFrame } from "../../components/AppFrame.tsx";

export default async function Layout({ children }: { children: ReactNode }) {
  const { ctx, lang, t } = await requirePage("learn");
  const nav = [{ href: "/learn", label: t("nav.learn") }, { href: "/learn/results", label: t("nav.results") }, { href: "/learn/standards", label: t("nav.standards") }, { href: "/learn/practical", label: t("nav.practical") }, { href: "/learn/qsc", label: t("nav.qsc") }, { href: "/learn/inspections", label: t("nav.inspections") }, { href: "/learn/corrective", label: t("nav.corrective") }, { href: "/learn/notifications", label: t("nav.notifications") }];
  if (canUseAnalytics(ctx)) nav.push({ href: "/learn/analytics", label: t("nav.analytics") });
  if (canUseOrg(ctx)) nav.push({ href: "/org", label: t("nav.org") });
  if (canUseStudio(ctx)) nav.push({ href: "/studio", label: t("nav.studio") });
  return <AppFrame nav={nav} username={ctx.user.username} lang={lang} csrf={ctx.csrf} labels={{ language: t("common.language"), theme: t("common.theme"), logout: t("nav.logout") }}>
    {children}</AppFrame>;
}
