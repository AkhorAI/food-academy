import type { ReactNode } from "react";
import { LangSwitch, ThemeToggle } from "./Shell.tsx";

export function AuthCard({ title, lang, children, langLabel, themeLabel }: { title: string; lang: string; children: ReactNode; langLabel: string; themeLabel: string }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6">
      <div className="flex items-center justify-between">
        <span className="text-lg font-extrabold text-[var(--brand)]">MOM’S TOUCH</span>
        <div className="flex gap-2"><LangSwitch current={lang} label={langLabel} /><ThemeToggle label={themeLabel} /></div>
      </div>
      <section className="space-y-4 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-6 shadow-sm">
        <h1 className="text-xl font-bold">{title}</h1>
        {children}
      </section>
    </main>
  );
}
