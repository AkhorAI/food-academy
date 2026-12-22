import type { ReactNode } from "react";
import Link from "next/link";
import { LangSwitch, ThemeToggle } from "./Shell.tsx";
import { LogoutButton } from "./forms.tsx";
import type { Lang } from "../lib/i18n/config.ts";

export interface NavItem { href: string; label: string }
/** Shared shell for the learner and studio areas (sidebar + header). */
export function AppFrame(p: { nav: NavItem[]; username: string; lang: Lang; csrf: string; labels: { language: string; theme: string; logout: string }; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-[var(--line)] bg-[var(--card)] p-4 md:w-64 md:border-e">
        <p className="mb-6 text-lg font-extrabold text-[var(--brand)]">MOM’S TOUCH</p>
        <nav className="flex flex-wrap gap-2 md:flex-col">
          {p.nav.map((n) => <Link key={n.href} href={n.href} className="rounded-lg px-3 py-2 hover:bg-[var(--hover)]">{n.label}</Link>)}
        </nav>
      </aside>
      <div className="flex-1">
        <header className="flex items-center justify-between gap-3 border-b border-[var(--line)] p-4">
          <span className="text-sm text-[var(--muted)]">{p.username}</span>
          <div className="flex items-center gap-2"><LangSwitch current={p.lang} label={p.labels.language} /><ThemeToggle label={p.labels.theme} /><LogoutButton label={p.labels.logout} csrf={p.csrf} /></div>
        </header>
        <main className="mx-auto max-w-4xl space-y-6 p-6">{p.children}</main>
      </div>
    </div>
  );
}
