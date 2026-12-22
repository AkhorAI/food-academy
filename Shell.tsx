"use client";
import { useEffect, useState } from "react";
import { LANGS } from "../lib/i18n/config.ts";

const NAMES: Record<string, string> = { uz: "O‘zbekcha", ru: "Русский", ko: "한국어", en: "English", tr: "Türkçe", kk: "Қазақша", ar: "العربية" };

export function LangSwitch({ current, label }: { current: string; label: string }) {
  return (
    <select aria-label={label} value={current} className="rounded-lg border border-[var(--line)] bg-[var(--card)] px-2 py-1 text-sm"
      onChange={(e) => { document.cookie = `lang=${e.target.value}; path=/; max-age=31536000; samesite=lax`; location.reload(); }}>
      {LANGS.map((l) => <option key={l} value={l}>{NAMES[l]}</option>)}
    </select>
  );
}

export function ThemeToggle({ label }: { label: string }) {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.dataset.theme === "dark"), []);
  return (
    <button type="button" aria-label={label} className="rounded-lg border border-[var(--line)] px-2 py-1 text-sm hover:bg-[var(--hover)]"
      onClick={() => { const n = dark ? "light" : "dark"; document.documentElement.dataset.theme = n; try { localStorage.setItem("theme", n); } catch {} setDark(!dark); }}>
      {dark ? "☀" : "☾"}
    </button>
  );
}
