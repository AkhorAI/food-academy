"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, ErrorBox, Field, inputCls, btnCls, btn2Cls, useSubmit } from "./ui.tsx";
import { LANGS } from "../lib/i18n/config.ts";

type L = Record<string, string>;
const noErr: Record<string, string> = {}; // messages come from the server-side translated dictionary (ErrorProvider)

/** Archive / restore with a mandatory reason — shared by regions and restaurants. */
function ArchiveControl({ url, archived, l, csrf }: { url: string; archived: boolean; l: L; csrf: string }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error);
  const [open, setOpen] = useState(false); const [reason, setReason] = useState("");
  return (
    <div className="space-y-2">
      <button type="button" className={btn2Cls} onClick={() => setOpen(!open)}>{archived ? l.restore : l.archive}</button>
      {open && (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); s.run(async () => { await api(url, "POST", { archive: !archived, reason }, csrf); setOpen(false); setReason(""); r.refresh(); }); }}>
          <input className={inputCls} placeholder={l.reason} minLength={10} required value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className={btnCls} disabled={s.busy}>{l.confirm}</button>
        </form>
      )}
      <ErrorBox msg={s.error} />
    </div>
  );
}

export function RegionCreate({ l, csrf, countryId }: { l: L; csrf: string; countryId: string }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error); const [name, setName] = useState("");
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); s.run(async () => { await api("/api/org/regions", "POST", { countryId, name }, csrf); setName(""); r.refresh(); }); }}>
      <div className="min-w-56 flex-1"><Field label={l.regionName}><input className={inputCls} required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field></div>
      <button className={btnCls} disabled={s.busy}>{l.regionCreate}</button>
      <div className="w-full"><ErrorBox msg={s.error} /></div>
    </form>
  );
}

export function RegionRow({ region, l, csrf, canManage }: { region: { id: string; name: string; archivedAt: string | null; activeRestaurants: number }; l: L; csrf: string; canManage: boolean }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error);
  const [edit, setEdit] = useState(false); const [name, setName] = useState(region.name);
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--card)] p-4">
      <div>
        {edit ? (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); s.run(async () => { await api(`/api/org/regions/${region.id}`, "PUT", { name }, csrf); setEdit(false); r.refresh(); }); }}>
            <input className={inputCls} required minLength={2} value={name} onChange={(e) => setName(e.target.value)} />
            <button className={btnCls} disabled={s.busy}>{l.save}</button>
          </form>
        ) : <p className="font-semibold">{region.name}</p>}
        <p className="text-xs text-[var(--muted)]">{region.archivedAt ? l.archived : l.active} · {region.activeRestaurants} {l.restaurants}</p>
        <ErrorBox msg={s.error} />
      </div>
      {canManage && (
        <div className="flex items-start gap-2">
          {!region.archivedAt && <button type="button" className={btn2Cls} onClick={() => setEdit(!edit)}>{l.rename}</button>}
          <ArchiveControl url={`/api/org/regions/${region.id}/archive`} archived={!!region.archivedAt} l={l} csrf={csrf} />
        </div>
      )}
    </div>
  );
}

export function RestaurantCreate({ l, csrf, regions, countryCode }: { l: L; csrf: string; regions: { id: string; name: string }[]; countryCode: string }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error);
  const [f, setF] = useState({ regionId: regions[0]?.id ?? "", code: `${countryCode}-`, name: "", address: "", openedAt: "" });
  return (
    <form className="grid gap-3 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-4 sm:grid-cols-6" onSubmit={(e) => { e.preventDefault(); s.run(async () => { await api("/api/org/restaurants", "POST", f, csrf); setF({ ...f, code: `${countryCode}-`, name: "", address: "", openedAt: "" }); r.refresh(); }); }}>
      <div className="sm:col-span-2"><Field label={l.region}><select className={inputCls} value={f.regionId} onChange={(e) => setF({ ...f, regionId: e.target.value })}>{regions.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field></div>
      <Field label={l.code}><input className={`${inputCls} font-mono uppercase`} pattern={`${countryCode}-[A-Za-z0-9]{2,12}`} required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} /></Field>
      <div className="sm:col-span-3"><Field label={l.name}><input className={inputCls} required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field></div>
      <div className="sm:col-span-3"><Field label={l.address}><input className={inputCls} maxLength={200} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field></div>
      <Field label={l.opened}><input className={inputCls} type="date" value={f.openedAt} onChange={(e) => setF({ ...f, openedAt: e.target.value })} /></Field>
      <div className="flex items-end"><button className={btnCls} disabled={s.busy}>{l.restaurantCreate}</button></div>
      <div className="sm:col-span-6"><ErrorBox msg={s.error} /></div>
    </form>
  );
}

export function RestaurantEditor({ l, csrf, r: rest, regions }: { l: L; csrf: string; r: { id: string; code: string; name: string; address: string | null; openedAt: string | null; regionId: string; archivedAt: string | null }; regions: { id: string; name: string }[] }) {
  const router = useRouter(); const s = useSubmit(noErr, l.error);
  const [f, setF] = useState({ name: rest.name, address: rest.address ?? "", openedAt: rest.openedAt ?? "", regionId: rest.regionId });
  const archived = !!rest.archivedAt;
  return (
    <div className="space-y-6">
      <form className="grid gap-3 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); s.run(async () => { await api(`/api/org/restaurants/${rest.id}`, "PUT", { name: f.name, address: f.address || null, openedAt: f.openedAt || null, regionId: f.regionId }, csrf); router.refresh(); }); }}>
        <Field label={l.code}><input className={`${inputCls} font-mono`} disabled value={rest.code} /></Field>
        <Field label={l.region}><select className={inputCls} disabled={archived} value={f.regionId} onChange={(e) => setF({ ...f, regionId: e.target.value })}>{regions.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        <Field label={l.name}><input className={inputCls} required minLength={2} disabled={archived} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label={l.opened}><input className={inputCls} type="date" disabled={archived} value={f.openedAt} onChange={(e) => setF({ ...f, openedAt: e.target.value })} /></Field>
        <div className="sm:col-span-2"><Field label={l.address}><input className={inputCls} maxLength={200} disabled={archived} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field></div>
        <div className="sm:col-span-2 space-y-2"><ErrorBox msg={s.error} />{!archived && <button className={btnCls} disabled={s.busy}>{l.save}</button>}</div>
      </form>
      <ArchiveControl url={`/api/org/restaurants/${rest.id}/archive`} archived={archived} l={l} csrf={csrf} />
    </div>
  );
}

export function CountrySettings({ l, csrf, c }: { l: L; csrf: string; c: { id: string; name: string; defaultLang: string; enabledLangs: string[]; timezone: string } }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error);
  const [f, setF] = useState({ name: c.name, defaultLang: c.defaultLang, enabledLangs: c.enabledLangs, timezone: c.timezone });
  const toggle = (x: string) => setF({ ...f, enabledLangs: f.enabledLangs.includes(x) ? f.enabledLangs.filter((y) => y !== x) : [...f.enabledLangs, x] });
  return (
    <form className="grid gap-3 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); s.run(async () => { await api(`/api/org/countries/${c.id}`, "PUT", { ...f, enabledLangs: Array.from(new Set([...f.enabledLangs, f.defaultLang])) }, csrf); r.refresh(); }); }}>
      <Field label={l.name}><input className={inputCls} required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label={l.timezone}><input className={inputCls} required value={f.timezone} onChange={(e) => setF({ ...f, timezone: e.target.value })} placeholder="Asia/Tashkent" /></Field>
      <Field label={l.defaultLang}><select className={inputCls} value={f.defaultLang} onChange={(e) => setF({ ...f, defaultLang: e.target.value })}>{LANGS.map((x) => <option key={x}>{x}</option>)}</select></Field>
      <div><span className="mb-1 block text-sm font-medium">{l.languages}</span><div className="flex flex-wrap gap-3">{LANGS.map((x) => <label key={x} className="flex items-center gap-1 text-sm"><input type="checkbox" checked={f.enabledLangs.includes(x) || x === f.defaultLang} disabled={x === f.defaultLang} onChange={() => toggle(x)} />{x}</label>)}</div></div>
      <div className="sm:col-span-2 space-y-2"><ErrorBox msg={s.error} /><button className={btnCls} disabled={s.busy}>{l.save}</button></div>
    </form>
  );
}
