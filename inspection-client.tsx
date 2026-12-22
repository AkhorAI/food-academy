"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ErrorBox, Field, inputCls, btnCls, btn2Cls, useSubmit } from "./ui.tsx";
import { LANGS } from "../lib/i18n/config.ts";

type L = Record<string, string>;
const noErr: Record<string, string> = {};

export function StartInspection({ l, csrf, restaurants, templates }: { l: L; csrf: string; restaurants: { id: string; label: string; countryId: string }[]; templates: { id: string; title: string; countryId: string | null }[] }) {
  const r = useRouter(); const s = useSubmit(noErr, l["common.error"]); const [rid, setR] = useState(restaurants[0]?.id ?? ""); const [tid, setT] = useState(templates[0]?.id ?? "");
  if (!restaurants.length || !templates.length) return null;
  const country = restaurants.find((x) => x.id === rid)?.countryId;
  const tpls = templates.filter((x) => x.countryId === null || x.countryId === country);
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); s.run(async () => { const x = await api<{ item: { id: string } }>("/api/inspections", "POST", { restaurantId: rid, templateId: tpls.some((p) => p.id === tid) ? tid : tpls[0]?.id }, csrf); r.push(`/learn/inspections/${x.item.id}`); }); }}>
      <Field label={l["insp.restaurant"]}><select className={inputCls} value={rid} onChange={(e) => setR(e.target.value)}>{restaurants.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></Field>
      <Field label={l["insp.checklist"]}><select className={inputCls} value={tid} onChange={(e) => setT(e.target.value)}>{tpls.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select></Field>
      <button className={btnCls} disabled={s.busy || !tpls.length}>{l["insp.start"]}</button><div className="w-full"><ErrorBox msg={s.error} /></div>
    </form>
  );
}

interface Item { id: string; text: string; guidance: string | null; severity: string; mandatory: boolean; maxScore: number }
type Ans = { result: "PASS" | "FAIL" | "NOT_APPLICABLE" | null; note: string; responsibleId: string; media: string[] };
export function InspectForm({ l, csrf, inspectionId, items, people, countryId, evidenceOnFail }: { l: L; csrf: string; inspectionId: string; items: Item[]; people: { id: string; label: string }[]; countryId: string; evidenceOnFail: boolean }) {
  const r = useRouter(); const s = useSubmit(noErr, l["common.error"]);
  const [a, setA] = useState<Record<string, Ans>>(Object.fromEntries(items.map((i) => [i.id, { result: null, note: "", responsibleId: "", media: [] }])));
  const file = useRef<HTMLInputElement>(null); const [target, setTarget] = useState<string | null>(null);
  const set = (id: string, p: Partial<Ans>) => setA((x) => ({ ...x, [id]: { ...x[id], ...p } }));
  async function upload(f: File, itemId: string) {
    await s.run(async () => {
      const up = await api<{ url: string; token: string; headers: Record<string, string> }>("/api/media/upload", "POST", { fileName: f.name, mimeType: f.type, size: f.size, countryId }, csrf);
      const put = await fetch(up.url, { method: "PUT", headers: up.headers, body: f }); if (!put.ok) throw new Error("put");
      const c = await api<{ id: string }>("/api/media/confirm", "POST", { token: up.token }, csrf);
      setA((x) => ({ ...x, [itemId]: { ...x[itemId], media: [...x[itemId].media, c.id] } }));
    });
  }
  const ready = items.every((i) => { const x = a[i.id]; return x.result && (x.result !== "FAIL" || (x.note.trim().length >= 3 && (!evidenceOnFail || x.media.length > 0))); });
  const [done, setDone] = useState<{ scorePct: number; passed: boolean; findings: number } | null>(null);
  if (done) return <div className={`rounded-xl p-4 ${done.passed ? "bg-green-500/10" : "bg-red-500/10"}`}><p className="text-lg font-semibold">{done.passed ? l["insp.passed"] : l["insp.failed"]} · {done.scorePct}%</p><p>{l["insp.findings"]}: {done.findings}</p><button className={btn2Cls} onClick={() => r.refresh()}>OK</button></div>;
  return (
    <div className="space-y-4">
      <input ref={file} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f && target) void upload(f, target); e.target.value = ""; }} />
      <ol className="space-y-3">{items.map((it, n) => { const x = a[it.id]; return (
        <li key={it.id} className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--card)] p-3">
          <p className="font-medium">{n + 1}. {it.text} {it.mandatory && <span className="ms-1 rounded bg-red-500/10 px-2 py-0.5 text-xs text-red-600">{l["insp.mandatory"]}</span>} <span className="text-xs text-[var(--muted)]">{l[`sev.${it.severity}`]}</span></p>
          {it.guidance && <p className="text-sm text-[var(--muted)]">{it.guidance}</p>}
          <div className="flex flex-wrap gap-2">{(["PASS", "FAIL", "NOT_APPLICABLE"] as const).map((v) => <button key={v} type="button" onClick={() => set(it.id, { result: v })} className={`rounded-lg border px-3 py-1 text-sm ${x.result === v ? (v === "FAIL" ? "border-red-600 bg-red-500/10 font-semibold" : "border-[var(--brand)] bg-[var(--hover)] font-semibold") : "border-[var(--line)]"}`}>{v === "PASS" ? l["insp.pass"] : v === "FAIL" ? l["insp.fail"] : l["insp.na"]}</button>)}</div>
          {x.result === "FAIL" && <div className="space-y-2">
            <input className={inputCls} placeholder={l["insp.note"]} maxLength={500} value={x.note} onChange={(e) => set(it.id, { note: e.target.value })} />
            <select className={inputCls} value={x.responsibleId} onChange={(e) => set(it.id, { responsibleId: e.target.value })}><option value="">{l["insp.responsible"]}</option>{people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
            <button type="button" className={btn2Cls} disabled={s.busy} onClick={() => { setTarget(it.id); file.current?.click(); }}>{l["insp.photo"]}{evidenceOnFail ? " *" : ""} ({x.media.length})</button></div>}
        </li>); })}</ol>
      <ErrorBox msg={s.error} />
      <div className="flex gap-2">
        <button className={btnCls} disabled={s.busy || !ready} onClick={() => s.run(async () => {
          const res = await api<{ scorePct: number; passed: boolean; findings: number }>(`/api/inspections/${inspectionId}/complete`, "POST", { results: items.map((i) => ({ itemId: i.id, result: a[i.id].result, note: a[i.id].note || undefined, responsibleId: a[i.id].responsibleId || null, evidenceMediaIds: a[i.id].media })) }, csrf); setDone(res); })}>{l["insp.complete"]}</button>
        <button className={btn2Cls} disabled={s.busy} onClick={() => s.run(async () => { await api(`/api/inspections/${inspectionId}/cancel`, "POST", {}, csrf); r.push("/learn/inspections"); })}>{l["insp.cancel"]}</button>
      </div>
    </div>
  );
}

export function CorrectiveButtons({ l, csrf, id, can, people }: { l: L; csrf: string; id: string; can: { assign: boolean; start: boolean; resolve: boolean; verify: boolean; reopen: boolean }; people: { id: string; label: string }[] }) {
  const r = useRouter(); const s = useSubmit(noErr, l["common.error"]); const [note, setNote] = useState(""); const [who, setWho] = useState("");
  const go = (action: string, body: object = {}) => s.run(async () => { await api(`/api/corrective/${id}/${action}`, "POST", body, csrf); setNote(""); r.refresh(); });
  if (!Object.values(can).some(Boolean)) return null;
  return (
    <div className="mt-2 space-y-2">
      {(can.resolve || can.reopen) && <input className={inputCls} placeholder={l["ca.note"]} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />}
      <div className="flex flex-wrap items-center gap-2">
        {can.start && <button className={btn2Cls} disabled={s.busy} onClick={() => go("start")}>{l["ca.start"]}</button>}
        {can.resolve && <button className={btnCls} disabled={s.busy || note.trim().length < 5} onClick={() => go("resolve", { note })}>{l["ca.resolve"]}</button>}
        {can.verify && <button className={btnCls} disabled={s.busy} onClick={() => go("verify")}>{l["ca.verify"]}</button>}
        {can.reopen && <button className={btn2Cls} disabled={s.busy || note.trim().length < 5} onClick={() => go("reopen", { note })}>{l["ca.reopen"]}</button>}
        {can.assign && people.length > 0 && <><select className={inputCls + " w-auto"} value={who} onChange={(e) => setWho(e.target.value)}><option value="">{l["ca.assign"]}…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
          <button className={btn2Cls} disabled={s.busy || !who} onClick={() => go("assign", { assigneeId: who })}>{l["ca.assign"]}</button></>}
      </div>
      <ErrorBox msg={s.error} />
    </div>
  );
}

// ───────── checklist template editor (Studio) ─────────
const TYPES = ["DAILY", "OPENING", "CLOSING", "KITCHEN_INSPECTION", "FOOD_SAFETY_INSPECTION", "QSC_AUDIT", "EQUIPMENT_INSPECTION"];
const AREAS = ["GENERAL", "QUALITY", "SERVICE", "CLEANLINESS", "PROFIT", "PEOPLE", "PROMOTION"];
export interface CkData { id?: string; code: string; type: string; area: string; passPct: number; evidenceOnFail: boolean; countryId: string | null; status?: string; tr: Record<string, { title: string; instruction: string }>; items: { maxScore: number; severityIfFail: string; isMandatoryControl: boolean; texts: Record<string, string> }[] }

export function ChecklistEditor({ l, csrf, init, canEdit, canReview, canPublish }: { l: L; csrf: string; init: CkData; canEdit: boolean; canReview: boolean; canPublish: boolean }) {
  const r = useRouter(); const s = useSubmit(noErr, l["common.error"]); const [t, setT] = useState(init); const [lang, setLang] = useState("en");
  const cur = t.tr[lang] ?? { title: "", instruction: "" };
  const payload = () => ({ code: t.code, type: t.type, area: t.area, passPct: t.passPct, evidenceOnFail: t.evidenceOnFail, countryId: t.countryId,
    translations: Object.fromEntries(Object.entries(t.tr).filter(([, v]) => v.title.trim()).map(([k, v]) => [k, { title: v.title, instruction: v.instruction || undefined }])),
    items: t.items.map((c) => ({ maxScore: c.maxScore, severityIfFail: c.severityIfFail, isMandatoryControl: c.isMandatoryControl, texts: Object.fromEntries(Object.entries(c.texts).filter(([, v]) => v.trim())) })) });
  const save = () => s.run(async () => { if (t.id) { await api(`/api/inspections/templates/${t.id}`, "PUT", payload(), csrf); r.refresh(); } else { const x = await api<{ item: { id: string } }>("/api/inspections/templates", "POST", payload(), csrf); r.push(`/studio/checklists/${x.item.id}`); } });
  const step = (st: string) => s.run(async () => { await api(`/api/inspections/templates/${t.id}`, "POST", { step: st }, csrf); r.refresh(); });
  const setC = (i: number, p: Partial<CkData["items"][number]>) => setT({ ...t, items: t.items.map((c, j) => (j === i ? { ...c, ...p } : c)) });
  const dir = lang === "ar" ? "rtl" : "ltr";
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-5">
        <Field label="Code"><input className={inputCls} disabled={!canEdit || !!t.id} pattern="[A-Z0-9\-]{3,30}" value={t.code} onChange={(e) => setT({ ...t, code: e.target.value.toUpperCase() })} /></Field>
        <Field label="Type"><select className={inputCls} disabled={!canEdit} value={t.type} onChange={(e) => setT({ ...t, type: e.target.value })}>{TYPES.map((x) => <option key={x} value={x}>{l[`ctype.${x}`]}</option>)}</select></Field>
        <Field label="Area"><select className={inputCls} disabled={!canEdit} value={t.area} onChange={(e) => setT({ ...t, area: e.target.value })}>{AREAS.map((x) => <option key={x}>{x}</option>)}</select></Field>
        <Field label={l["prac.pass_mark"] + " %"}><input type="number" min={1} max={100} className={inputCls} disabled={!canEdit} value={t.passPct} onChange={(e) => setT({ ...t, passPct: Number(e.target.value) })} /></Field>
        <label className="flex items-end gap-2 pb-2"><input type="checkbox" disabled={!canEdit} checked={t.evidenceOnFail} onChange={(e) => setT({ ...t, evidenceOnFail: e.target.checked })} />{l["insp.photo"]}</label>
      </div>
      <div className="flex flex-wrap gap-2">{LANGS.map((lg) => <button key={lg} type="button" onClick={() => setLang(lg)} className={`rounded-lg border px-3 py-1 text-sm ${lg === lang ? "border-[var(--brand)] bg-[var(--hover)] font-semibold" : "border-[var(--line)]"}`}>{lg}{t.tr[lg]?.title ? " ✓" : ""}</button>)}</div>
      <Field label={l["studio.course_title"]}><input dir={dir} className={inputCls} disabled={!canEdit} value={cur.title} onChange={(e) => setT({ ...t, tr: { ...t.tr, [lang]: { ...cur, title: e.target.value } } })} /></Field>
      <ol className="space-y-2">{t.items.map((c, i) => (
        <li key={i} className="space-y-2 rounded-lg border border-[var(--line)] p-3">
          <input dir={dir} className={inputCls} disabled={!canEdit} placeholder={`${i + 1}.`} value={c.texts[lang] ?? ""} onChange={(e) => setC(i, { texts: { ...c.texts, [lang]: e.target.value } })} />
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <select className={inputCls + " w-auto"} disabled={!canEdit} value={c.severityIfFail} onChange={(e) => setC(i, { severityIfFail: e.target.value })}>{["MINOR", "MAJOR", "CRITICAL"].map((x) => <option key={x} value={x}>{l[`sev.${x}`]}</option>)}</select>
            <label>max <input className={inputCls + " w-20"} type="number" min={1} max={10} disabled={!canEdit} value={c.maxScore} onChange={(e) => setC(i, { maxScore: Number(e.target.value) })} /></label>
            <label className="flex items-center gap-1"><input type="checkbox" disabled={!canEdit} checked={c.isMandatoryControl} onChange={(e) => setC(i, { isMandatoryControl: e.target.checked })} />{l["insp.mandatory"]}</label>
            {canEdit && t.items.length > 1 && <button type="button" onClick={() => setT({ ...t, items: t.items.filter((_, j) => j !== i) })}>✕</button>}</div>
        </li>))}</ol>
      {canEdit && <button type="button" className="text-sm underline" onClick={() => setT({ ...t, items: [...t.items, { maxScore: 1, severityIfFail: "MINOR", isMandatoryControl: false, texts: {} }] })}>+</button>}
      <ErrorBox msg={s.error} />
      <div className="flex flex-wrap items-center gap-2">
        {canEdit && <button className={btnCls} disabled={s.busy} onClick={save}>{l["studio.save"]}</button>}
        {t.id && t.status === "DRAFT" && canEdit && <button className={btn2Cls} disabled={s.busy} onClick={() => step("submit")}>{l["studio.submit"]}</button>}
        {t.id && canReview && t.status === "IN_REVIEW" && <button className={btn2Cls} disabled={s.busy} onClick={() => step("approve")}>{l["studio.approve"]}</button>}
        {t.id && canReview && (t.status === "IN_REVIEW" || t.status === "APPROVED") && <button className={btn2Cls} disabled={s.busy} onClick={() => step("reject")}>{l["studio.reject"]}</button>}
        {t.id && canPublish && t.status === "APPROVED" && <button className={btnCls} disabled={s.busy} onClick={() => step("publish")}>{l["studio.publish"]}</button>}
        {t.status && <span className="rounded bg-[var(--hover)] px-2 py-1 text-xs">{l["studio.status"]}: {t.status}</span>}
      </div>
    </div>
  );
}
