"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, ErrorBox, Field, inputCls, btnCls, btn2Cls, useSubmit } from "./ui.tsx";
import { LANGS } from "../lib/i18n/config.ts";

type L = Record<string, string>;
const ERR: L = { country_exists: "Country already exists", username_taken: "Login already in use", country_has_active_restaurants: "Country still has active restaurants", forbidden: "Not allowed", validation_error: "Check the fields", bad_csrf: "Session expired — reload the page", already_archived: "Already archived" };

export interface CountryRow { id: string; code: string; name: string; defaultLang: string; archivedAt: string | null; frozenAt: string | null; regions: number; restaurants: number }

export function CountryCreate({ l, csrf }: { l: L; csrf: string }) {
  const r = useRouter(); const s = useSubmit(ERR, l.error);
  const [f, setF] = useState({ code: "", name: "", defaultLang: "en", timezone: "UTC" });
  return (
    <form className="grid gap-3 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-4 sm:grid-cols-5"
      onSubmit={(e) => { e.preventDefault(); s.run(async () => { await api("/api/owner/countries", "POST", { ...f, code: f.code.toUpperCase(), enabledLangs: Array.from(new Set([f.defaultLang, "en"])) }, csrf); setF({ ...f, code: "", name: "" }); r.refresh(); }); }}>
      <Field label={l.code}><input className={inputCls} maxLength={2} required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
      <div className="sm:col-span-2"><Field label={l.name}><input className={inputCls} required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field></div>
      <Field label={l.language}><select className={inputCls} value={f.defaultLang} onChange={(e) => setF({ ...f, defaultLang: e.target.value })}>{LANGS.map((x) => <option key={x}>{x}</option>)}</select></Field>
      <div className="flex items-end"><button className={btnCls} disabled={s.busy}>{l.create}</button></div>
      <div className="sm:col-span-5"><ErrorBox msg={s.error} /></div>
    </form>
  );
}

export function CountryRowActions({ c, l, csrf }: { c: CountryRow; l: L; csrf: string }) {
  const r = useRouter(); const s = useSubmit(ERR, l.error);
  const [mode, setMode] = useState<null | "archive" | "invite">(null);
  const [reason, setReason] = useState(""); const [inv, setInv] = useState({ username: "", fullName: "" }); const [link, setLink] = useState<string | null>(null);
  if (c.archivedAt) return <span className="text-xs text-[var(--muted)]">{l.archived}</span>;
  return (
    <div className="space-y-2">
      <div className="flex gap-2"><button className={btn2Cls} onClick={() => setMode(mode === "invite" ? null : "invite")}>{l.invite}</button><button className={btn2Cls} onClick={() => setMode(mode === "archive" ? null : "archive")}>{l.archive}</button></div>
      {mode === "archive" && (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); s.run(async () => { await api(`/api/owner/countries/${c.id}/archive`, "POST", { reason }, csrf); setMode(null); r.refresh(); }); }}>
          <input className={inputCls} placeholder={l.reason} minLength={10} required value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className={btnCls} disabled={s.busy}>{l.confirm}</button>
        </form>
      )}
      {mode === "invite" && !link && (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); s.run(async () => { const res = await api<{ inviteToken: string }>(`/api/owner/countries/${c.id}/ceo`, "POST", inv, csrf); setLink(`${location.origin}/accept-invite?token=${res.inviteToken}`); }); }}>
          <input className={inputCls} type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder={l.username} required value={inv.username} onChange={(e) => setInv({ ...inv, username: e.target.value })} />
          <input className={inputCls} placeholder={l.fullname} required minLength={2} value={inv.fullName} onChange={(e) => setInv({ ...inv, fullName: e.target.value })} />
          <button className={btnCls} disabled={s.busy}>{l.invite}</button>
        </form>
      )}
      {link && <div className="space-y-1 text-xs"><p>{l.link}</p><code className="block break-all rounded bg-[var(--hover)] p-2">{link}</code></div>}
      <ErrorBox msg={s.error} />
    </div>
  );
}

export function FreezePanel({ l, csrf, control, countries }: { l: L; csrf: string; control: { globalFreeze: boolean; killSwitch: boolean }; countries: { id: string; name: string; code: string; frozen: boolean }[] }) {
  const r = useRouter(); const s = useSubmit(ERR, l.error); const [reason, setReason] = useState("");
  const [cid, setCid] = useState(countries[0]?.id ?? "");
  const send = (kind: string, enabled: boolean, countryId?: string) => s.run(async () => { await api("/api/owner/freeze", "POST", { kind, enabled, reason, countryId }, csrf); setReason(""); r.refresh(); });
  const Row = ({ title, on, kind, countryId }: { title: string; on: boolean; kind: string; countryId?: string }) => (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--card)] p-4">
      <div><p className="font-medium">{title}</p><p className={`text-xs ${on ? "font-bold text-red-600" : "text-[var(--muted)]"}`}>{on ? l.on : l.off}</p></div>
      <button className={on ? btn2Cls : btnCls} disabled={s.busy || reason.trim().length < 10} onClick={() => send(kind, !on, countryId)}>{on ? l.disable : l.enable}</button>
    </div>
  );
  const cf = countries.find((c) => c.id === cid);
  return (
    <div className="space-y-4">
      <Field label={l.reason}><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <Row title={l.global} on={control.globalFreeze} kind="GLOBAL_FREEZE" />
      <Row title={l.kill} on={control.killSwitch} kind="KILL_SWITCH" />
      {countries.length > 0 && (
        <div className="space-y-2"><Field label={l.country}><select className={inputCls} value={cid} onChange={(e) => setCid(e.target.value)}>{countries.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}</select></Field>
          <Row title={`${l.country}: ${cf?.name ?? ""}`} on={!!cf?.frozen} kind="COUNTRY_FREEZE" countryId={cid} /></div>
      )}
      <ErrorBox msg={s.error} />
    </div>
  );
}

export interface AuditRow { id: string; action: string; entityType: string; actor: string | null; createdAt: string }
export function AuditViewer({ l, csrf, first, next }: { l: L; csrf: string; first: AuditRow[]; next: string | null }) {
  const s = useSubmit(ERR, l.error);
  const [rows, setRows] = useState(first); const [cursor, setCursor] = useState(next); const [verdict, setVerdict] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button className={btnCls} disabled={s.busy} onClick={() => s.run(async () => { const v = await api<{ brokenAtId: string | null }>("/api/owner/audit", "POST", {}, csrf); setVerdict(v.brokenAtId ? `${l.broken}${v.brokenAtId}` : l.intact); })}>{l.verify}</button>
        {verdict && <span className="text-sm">{verdict}</span>}
      </div>
      <ErrorBox msg={s.error} />
      <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--card)]">
        <table className="w-full text-start text-sm">
          <thead className="text-[var(--muted)]"><tr><th className="p-3 text-start">#</th><th className="p-3 text-start">{l.time}</th><th className="p-3 text-start">{l.actor}</th><th className="p-3 text-start">{l.action}</th></tr></thead>
          <tbody>{rows.map((x) => <tr key={x.id} className="border-t border-[var(--line)]"><td className="p-3">{x.id}</td><td className="p-3 whitespace-nowrap">{new Date(x.createdAt).toLocaleString()}</td><td className="p-3">{x.actor ?? "—"}</td><td className="p-3 font-mono text-xs">{x.action}</td></tr>)}</tbody>
        </table>
      </div>
      {cursor && <button className={btn2Cls} disabled={s.busy} onClick={() => s.run(async () => { const res = await api<{ items: AuditRow[]; nextBefore: string | null }>(`/api/owner/audit?before=${cursor}`, "GET"); setRows([...rows, ...res.items]); setCursor(res.nextBefore); })}>{l.more}</button>}
    </div>
  );
}
