"use client";
import { useRouter } from "next/navigation";
import { api, btn2Cls, useSubmit } from "./ui.tsx";
export function MarkAll({ label, csrf, error }: { label: string; csrf: string; error: string }) {
  const r = useRouter(); const s = useSubmit({}, error);
  return <button className={btn2Cls} disabled={s.busy} onClick={() => s.run(async () => { await api("/api/notifications", "POST", {}, csrf); r.refresh(); })}>{label}</button>;
}
