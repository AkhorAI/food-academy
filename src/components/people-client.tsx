"use client";
import { useState } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { api, ErrorBox, Field, inputCls, btnCls, btn2Cls, useSubmit } from "./ui.tsx";

type L = Record<string, string>;
const noErr: Record<string, string> = {};
export interface Opt { id: string; label: string }
export interface RestOpt { id: string; label: string; roles: Opt[] }
export interface MgrTarget { key: string; label: string; countryId: string; regionId: string | null; roles: Opt[] }

function InviteLink({ link, l }: { link: string; l: L }) {
  return (
    <div className="space-y-1 rounded-xl bg-[var(--hover)] p-3 text-xs">
      <p>{l.inviteLink}</p>
      <code className="block break-all">{link}</code>
      <button type="button" className={btn2Cls} onClick={() => navigator.clipboard?.writeText(link)}>⧉</button>
    </div>
  );
}
const linkOf = (token: string) => `${location.origin}/accept-invite?token=${token}`;

export function PeopleFilters({ l, restaurants }: { l: L; restaurants: Opt[] }) {
  const r = useRouter(); const path = usePathname(); const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const push = (k: string, v: string) => { const n = new URLSearchParams(sp.toString()); if (v) n.set(k, v); else n.delete(k); n.delete("page"); r.push(`${path}?${n}`); };
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); push("q", q.trim()); }}>
      <div className="min-w-56 flex-1"><input className={inputCls} placeholder={l.search} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <select className={inputCls + " max-w-56"} value={sp.get("restaurantId") ?? ""} onChange={(e) => push("restaurantId", e.target.value)}>
        <option value="">{l.allRestaurants}</option>{restaurants.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
      </select>
      <select className={inputCls + " max-w-44"} value={sp.get("status") ?? "ACTIVE"} onChange={(e) => push("status", e.target.value)}>
        <option value="ACTIVE">{l.stActive}</option><option value="SUSPENDED">{l.stSuspended}</option><option value="ARCHIVED">{l.stArchived}</option>
      </select>
      <button className={btn2Cls}>⌕</button>
    </form>
  );
}

export function Pager({ page, pages, l }: { page: number; pages: number; l: L }) {
  const r = useRouter(); const path = usePathname(); const sp = useSearchParams();
  const go = (p: number) => { const n = new URLSearchParams(sp.toString()); n.set("page", String(p)); r.push(`${path}?${n}`); };
  if (pages <= 1) return null;
  return <div className="flex items-center gap-3 text-sm"><button className={btn2Cls} disabled={page <= 1} onClick={() => go(page - 1)}>{l.prev}</button><span>{page} / {pages}</span><button className={btn2Cls} disabled={page >= pages} onClick={() => go(page + 1)}>{l.next}</button></div>;
}

export function AddPerson({ l, csrf, restaurants, managerTargets, positions, languages }: { l: L; csrf: string; restaurants: RestOpt[]; managerTargets: MgrTarget[]; positions: Opt[]; languages: string[] }) {
  const router = useRouter(); const s = useSubmit(noErr, l.error);
  const [kind, setKind] = useState<"EMPLOYEE" | "MANAGER">(restaurants.length ? "EMPLOYEE" : "MANAGER");
  const [link, setLink] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ username: "", fullName: "", phone: "", preferredLang: "en", restaurantId: restaurants[0]?.id ?? "", positionId: positions[0]?.id ?? "", role: restaurants[0]?.roles[0]?.id ?? "", hiredAt: today, targetKey: managerTargets[0]?.key ?? "", mRole: managerTargets[0]?.roles[0]?.id ?? "" });
  const rest = restaurants.find((x) => x.id === f.restaurantId); const tgt = managerTargets.find((x) => x.key === f.targetKey);
  if (!restaurants.length && !managerTargets.length) return null;
  const submit = () => s.run(async () => {
    const base = { username: f.username, fullName: f.fullName, phone: f.phone, preferredLang: f.preferredLang };
    const body = kind === "EMPLOYEE" ? { kind, ...base, restaurantId: f.restaurantId, positionId: f.positionId, role: f.role, hiredAt: f.hiredAt } : { kind, ...base, role: f.mRole, countryId: tgt!.countryId, ...(tgt!.regionId ? { regionId: tgt!.regionId } : {}) };
    const res = await api<{ inviteToken: string }>("/api/people", "POST", body, csrf);
    setLink(linkOf(res.inviteToken)); setF({ ...f, username: "", fullName: "", phone: "" }); router.refresh();
  });
  return (
    <form className="space-y-4 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <h2 className="text-lg font-semibold">{l.add}</h2>
      {restaurants.length > 0 && managerTargets.length > 0 && (
        <div className="flex gap-2">{(["EMPLOYEE", "MANAGER"] as const).map((k) => <button key={k} type="button" className={kind === k ? btnCls : btn2Cls} onClick={() => setKind(k)}>{k === "EMPLOYEE" ? l.employee : l.manager}</button>)}</div>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={l.fullname}><input className={inputCls} required minLength={2} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
        <Field label={l.username}><input className={inputCls} type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} required value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></Field>
        <Field label={l.phone}><input className={inputCls} type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        {kind === "EMPLOYEE" ? (<>
          <Field label={l.restaurant}><select className={inputCls} value={f.restaurantId} onChange={(e) => { const x = restaurants.find((y) => y.id === e.target.value)!; setF({ ...f, restaurantId: x.id, role: x.roles[0]?.id ?? "" }); }}>{restaurants.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></Field>
          <Field label={l.position}><select className={inputCls} value={f.positionId} onChange={(e) => setF({ ...f, positionId: e.target.value })}>{positions.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></Field>
          <Field label={l.role}><select className={inputCls} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{(rest?.roles ?? []).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></Field>
          <Field label={l.hired}><input className={inputCls} type="date" required value={f.hiredAt} onChange={(e) => setF({ ...f, hiredAt: e.target.value })} /></Field>
        </>) : (<>
          <Field label={`${l.country} / ${l.region}`}><select className={inputCls} value={f.targetKey} onChange={(e) => { const x = managerTargets.find((y) => y.key === e.target.value)!; setF({ ...f, targetKey: x.key, mRole: x.roles[0]?.id ?? "" }); }}>{managerTargets.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></Field>
          <Field label={l.role}><select className={inputCls} value={f.mRole} onChange={(e) => setF({ ...f, mRole: e.target.value })}>{(tgt?.roles ?? []).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></Field>
        </>)}
        <Field label={l.language}><select className={inputCls} value={f.preferredLang} onChange={(e) => setF({ ...f, preferredLang: e.target.value })}>{languages.map((x) => <option key={x}>{x}</option>)}</select></Field>
      </div>
      <ErrorBox msg={s.error} />
      <button className={btnCls} disabled={s.busy}>{l.add}</button>
      {link && <InviteLink link={link} l={l} />}
    </form>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <details className="rounded-xl border border-[var(--line)] bg-[var(--card)] p-4"><summary className="cursor-pointer font-medium">{title}</summary><div className="mt-3 space-y-3">{children}</div></details>;
}

export interface PersonActionProps {
  l: L; csrf: string; userId: string; status: string; pending: boolean; locked: boolean; mfaOn: boolean;
  hasEmployment: boolean; currentRestaurantId: string | null; currentPositionId: string | null; currentRole: string | null;
  restaurants: RestOpt[]; positions: Opt[]; managerTargets: MgrTarget[];
  managerRoles: { role: string; label: string; countryId: string; regionId: string | null; scopeLabel: string }[];
}

export function PersonActions(p: PersonActionProps) {
  const router = useRouter(); const s = useSubmit(noErr, p.l.error);
  const [reason, setReason] = useState(""); const [date, setDate] = useState(""); const [link, setLink] = useState<string | null>(null);
  const [toRest, setToRest] = useState(p.restaurants.find((r) => r.id !== p.currentRestaurantId)?.id ?? ""); const [pos, setPos] = useState(p.currentPositionId ?? p.positions[0]?.id ?? "");
  const [role, setRole] = useState(p.currentRole ?? ""); const [rhRest, setRhRest] = useState(p.restaurants[0]?.id ?? ""); const [rhRole, setRhRole] = useState(p.restaurants[0]?.roles[0]?.id ?? "");
  const [gKey, setGKey] = useState(p.managerTargets[0]?.key ?? ""); const [gRole, setGRole] = useState(p.managerTargets[0]?.roles[0]?.id ?? "");
  const act = (action: string, body: unknown, after?: (r: { inviteToken?: string }) => void) => s.run(async () => { const res = await api<{ inviteToken?: string }>(`/api/people/${p.userId}/${action}`, "POST", body, p.csrf); after?.(res); setReason(""); router.refresh(); });
  const dateField = <Field label={p.l.effective}><input className={inputCls} type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>;
  const reasonField = <Field label={p.l.reason}><input className={inputCls} minLength={10} required value={reason} onChange={(e) => setReason(e.target.value)} /></Field>;
  const sub = (fn: () => void) => (e: React.FormEvent) => { e.preventDefault(); fn(); };
  const restRoles = p.restaurants.find((r) => r.id === p.currentRestaurantId)?.roles ?? [];
  const rhRoles = p.restaurants.find((r) => r.id === rhRest)?.roles ?? [];
  const gTgt = p.managerTargets.find((x) => x.key === gKey);
  const eff = date ? { effectiveDate: date } : {};
  return (
    <div className="space-y-3">
      <ErrorBox msg={s.error} />
      {link && <InviteLink link={link} l={p.l} />}
      {p.status === "ACTIVE" && p.hasEmployment && (<>
        {restRoles.length > 0 && <Panel title={p.l.setRole}><form className="space-y-3" onSubmit={sub(() => act("role", { action: "SET_RESTAURANT_ROLE", role }))}><select className={inputCls} value={role} onChange={(e) => setRole(e.target.value)}>{restRoles.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select><button className={btnCls} disabled={s.busy || role === p.currentRole}>{p.l.apply}</button></form></Panel>}
        <Panel title={p.l.changePosition}><form className="space-y-3" onSubmit={sub(() => act("position", { positionId: pos, ...eff }))}><select className={inputCls} value={pos} onChange={(e) => setPos(e.target.value)}>{p.positions.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>{dateField}<button className={btnCls} disabled={s.busy || pos === p.currentPositionId}>{p.l.apply}</button></form></Panel>
        {p.restaurants.some((r) => r.id !== p.currentRestaurantId) && <Panel title={p.l.transfer}><form className="space-y-3" onSubmit={sub(() => act("transfer", { toRestaurantId: toRest, positionId: pos, reason, ...eff }))}>
          <select className={inputCls} value={toRest} onChange={(e) => setToRest(e.target.value)}>{p.restaurants.filter((r) => r.id !== p.currentRestaurantId).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
          <select className={inputCls} value={pos} onChange={(e) => setPos(e.target.value)}>{p.positions.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>{dateField}{reasonField}<button className={btnCls} disabled={s.busy}>{p.l.apply}</button></form></Panel>}
        <Panel title={p.l.terminate}><form className="space-y-3" onSubmit={sub(() => act("terminate", { reason, ...eff }))}>{dateField}{reasonField}<button className={btnCls} disabled={s.busy}>{p.l.terminate}</button></form></Panel>
      </>)}
      {p.status !== "ARCHIVED" && <Panel title={p.status === "SUSPENDED" ? p.l.unsuspend : p.l.suspend}><form className="space-y-3" onSubmit={sub(() => act("suspend", { suspend: p.status !== "SUSPENDED", reason }))}>{reasonField}<button className={btnCls} disabled={s.busy}>{p.status === "SUSPENDED" ? p.l.unsuspend : p.l.suspend}</button></form></Panel>}
      {p.status === "ARCHIVED" && p.restaurants.length > 0 && <Panel title={p.l.rehire}><form className="space-y-3" onSubmit={sub(() => act("rehire", { restaurantId: rhRest, positionId: pos, role: rhRole, hiredAt: date || new Date().toISOString().slice(0, 10) }, (r) => r.inviteToken && setLink(linkOf(r.inviteToken))))}>
        <select className={inputCls} value={rhRest} onChange={(e) => { setRhRest(e.target.value); setRhRole(p.restaurants.find((r) => r.id === e.target.value)?.roles[0]?.id ?? ""); }}>{p.restaurants.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
        <select className={inputCls} value={pos} onChange={(e) => setPos(e.target.value)}>{p.positions.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
        <select className={inputCls} value={rhRole} onChange={(e) => setRhRole(e.target.value)}>{rhRoles.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>{dateField}<button className={btnCls} disabled={s.busy}>{p.l.rehire}</button></form></Panel>}
      {p.status === "ACTIVE" && p.managerTargets.length > 0 && <Panel title={p.l.grant}><form className="space-y-3" onSubmit={sub(() => act("role", { action: "GRANT", role: gRole, countryId: gTgt!.countryId, ...(gTgt!.regionId ? { regionId: gTgt!.regionId } : {}) }))}>
        <select className={inputCls} value={gKey} onChange={(e) => { const x = p.managerTargets.find((y) => y.key === e.target.value)!; setGKey(x.key); setGRole(x.roles[0]?.id ?? ""); }}>{p.managerTargets.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select>
        <select className={inputCls} value={gRole} onChange={(e) => setGRole(e.target.value)}>{(gTgt?.roles ?? []).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select><button className={btnCls} disabled={s.busy}>{p.l.grant}</button></form></Panel>}
      {p.managerRoles.length > 0 && <div className="space-y-2">{p.managerRoles.map((m) => (
        <div key={`${m.role}${m.regionId ?? m.countryId}`} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--line)] p-3 text-sm"><span>{m.label} — {m.scopeLabel}</span>
          <button className={btn2Cls} disabled={s.busy} onClick={() => act("role", { action: "REVOKE", role: m.role, countryId: m.countryId, ...(m.regionId ? { regionId: m.regionId } : {}) })}>{p.l.revoke}</button></div>))}</div>}
      <div className="flex flex-wrap gap-2">
        {p.pending && p.status === "ACTIVE" && <button className={btn2Cls} disabled={s.busy} onClick={() => act("resend-invite", {}, (r) => r.inviteToken && setLink(linkOf(r.inviteToken)))}>{p.l.resend}</button>}
        {p.locked && <button className={btn2Cls} disabled={s.busy} onClick={() => act("unlock", {})}>{p.l.unlock}</button>}
      </div>
      {p.mfaOn && <Panel title={p.l.resetMfa}><form className="space-y-3" onSubmit={sub(() => act("reset-mfa", { reason }))}>{reasonField}<button className={btnCls} disabled={s.busy}>{p.l.resetMfa}</button></form></Panel>}
    </div>
  );
}
