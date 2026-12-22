import type { ReactNode } from "react";
import { requirePage } from "../../lib/page.ts";
import { AppFrame } from "../../components/AppFrame.tsx";

export default async function Layout({ children }: { children: ReactNode }) {
  const { ctx, lang, t } = await requirePage("studio");
  const nav = [{ href: "/studio", label: t("studio.title") }, { href: "/studio/review", label: t("studio.review") }, { href: "/studio/questions", label: t("studio.questions") }, { href: "/studio/quizzes", label: t("studio.quizzes") }, { href: "/studio/standards", label: t("nav.standards") }, { href: "/studio/practical", label: t("nav.practical") }, { href: "/studio/checklists", label: t("nav.inspections") }, { href: "/learn", label: t("nav.learn") }];
  return <AppFrame nav={nav} username={ctx.user.username} lang={lang} csrf={ctx.csrf} labels={{ language: t("common.language"), theme: t("common.theme"), logout: t("nav.logout") }}>
    {children}</AppFrame>;
}
