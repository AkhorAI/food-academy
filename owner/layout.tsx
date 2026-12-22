import type { ReactNode } from "react";
import Link from "next/link";
import { requirePage } from "../../lib/page.ts";
import { LangSwitch, ThemeToggle } from "../../components/Shell.tsx";
import { LogoutButton } from "../../components/forms.tsx";

export default async function OwnerLayout({ children }: { children: ReactNode }) {
  const { ctx, lang, t } = await requirePage("owner");
  const nav = [["/owner", "nav.dashboard"], ["/owner/countries", "nav.countries"], ["/org", "nav.org"], ["/people", "nav.people"], ["/owner/freeze", "nav.freeze"], ["/owner/audit", "nav.audit"]] as const;
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-[var(--line)] bg-[var(--card)] p-4 md:w-64 md:border-e">
        <p className="mb-6 text-lg font-extrabold text-[var(--brand)]">MOM’S TOUCH</p>
        <nav className="flex gap-2 md:flex-col">{nav.map(([href, k]) => <Link key={href} href={href} className="rounded-lg px-3 py-2 hover:bg-[var(--hover)]">{t(k)}</Link>)}</nav>
      </aside>
      <div className="flex-1">
        <header className="flex items-center justify-between gap-3 border-b border-[var(--line)] p-4">
          <span className="text-sm text-[var(--muted)]">{ctx.user.username}</span>
          <div className="flex items-center gap-2"><LangSwitch current={lang} label={t("common.language")} /><ThemeToggle label={t("common.theme")} /><LogoutButton label={t("nav.logout")} csrf={ctx.csrf} /></div>
        </header>
        <main className="space-y-6 p-6">{children}</main>
      </div>
    </div>
  );
}
