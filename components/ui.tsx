"use client";
import { useState, type ReactNode, type FormEvent } from "react";
import { api, ApiError } from "./api-client.ts";
import { useErrorDict } from "./error-context.tsx";

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block text-sm"><span className="mb-1 block font-medium">{label}</span>{children}</label>
);
export const inputCls = "w-full rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-2 outline-none focus:ring-2 focus:ring-[var(--brand)]";
export const btnCls = "rounded-lg bg-[var(--brand)] px-4 py-2 font-semibold text-[var(--on-brand)] hover:opacity-90 disabled:opacity-50";
export const btn2Cls = "rounded-lg border border-[var(--line)] px-4 py-2 hover:bg-[var(--hover)] disabled:opacity-50";

/** Generic submit helper: busy state + error code display (codes are translated by the page via `errors`). */
export function useSubmit(errors: Record<string, string>, fallback: string) {
  const dict = useErrorDict(); // translated messages from the server layout win over the English defaults
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) {
      setError(e instanceof ApiError ? (dict[e.code] ?? errors[e.code] ?? `${fallback} (${e.code})`) : fallback);
    } finally { setBusy(false); }
  }
  return { busy, error, run, setError };
}
export const ErrorBox = ({ msg }: { msg: string | null }) => msg ? <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400">{msg}</p> : null;
export { api };
export type { FormEvent };
