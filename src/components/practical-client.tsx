"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ErrorBox, Field, inputCls, btnCls, btn2Cls, useSubmit } from "./ui.tsx";

type L = Record<string, string>;
const noErr: Record<string, string> = {};

export function AssignForm({ l, csrf, employees, templates }: { l: L; csrf: string; employees: { id: string; label: string }[]; templates: { id: string; title: string }[] }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error); const [e, setE] = useState(employees[0]?.id ?? ""); const [t, setT] = useState(templates[0]?.id ?? "");
  if (!employees.length || !templates.length) return null;
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(ev) => { ev.preventDefault(); s.run(async () => { const x = await api<{ item: { id: string } }>("/api/practical", "POST", { employeeId: e, templateId: t }, csrf); r.push(`/learn/practical/${x.item.id}`); }); }}>
      <Field label={l.employee}><select className={inputCls} value={e} onChange={(ev) => setE(ev.target.value)}>{employees.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></Field>
      <Field label={l.template}><select className={inputCls} value={t} onChange={(ev) => setT(ev.target.value)}>{templates.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select></Field>
      <button className={btnCls} disabled={s.busy}>{l.assign}</button><div className="w-full"><ErrorBox msg={s.error} /></div>
    </form>
  );
}

interface Crit { id: string; text: string; maxScore: number; isCritical: boolean; score: number | null; note: string | null }
/** Trainer's scoring form. Pass/fail is NOT chosen here — the server computes it from the scores. */
export function EvaluateForm({ l, csrf, assessmentId, criteria, countryId, hasEvidence, evidenceRequired }: { l: L; csrf: string; assessmentId: string; criteria: Crit[]; countryId: string | null; hasEvidence: boolean; evidenceRequired: boolean }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error);
  const [sc, setSc] = useState<Record<string, number>>(Object.fromEntries(criteria.map((c) => [c.id, c.score ?? 0])));
  const [notes, setNotes] = useState<Record<string, string>>(Object.fromEntries(criteria.map((c) => [c.id, c.note ?? ""])));
  const [photos, setPhotos] = useState<string[]>([]); const [comment, setComment] = useState(""); const file = useRef<HTMLInputElement>(null);
  async function upload(f: File) {
    await s.run(async () => {
      const up = await api<{ url: string; token: string; headers: Record<string, string> }>("/api/media/upload", "POST", { fileName: f.name, mimeType: f.type, size: f.size, countryId }, csrf);
      const put = await fetch(up.url, { method: "PUT", headers: up.headers, body: f }); if (!put.ok) throw new Error("put");
      const c = await api<{ id: string }>("/api/media/confirm", "POST", { token: up.token }, csrf);
      setPhotos((x) => [...x, c.id]);
    });
  }
  return (
    <div className="space-y-4">
      <ol className="space-y-3">
        {criteria.map((c, i) => (
          <li key={c.id} className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--card)] p-3">
            <p className="font-medium">{i + 1}. {c.text} {c.isCritical && <span className="ms-1 rounded bg-red-500/10 px-2 py-0.5 text-xs text-red-600">{l.critical}</span>}</p>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm">{l.score}: <input className={inputCls + " w-20"} type="number" min={0} max={c.maxScore} value={sc[c.id]} onChange={(e) => setSc({ ...sc, [c.id]: Number(e.target.value) })} /> / {c.maxScore}</label>
              <input className={inputCls + " flex-1"} placeholder={l.comment} maxLength={500} value={notes[c.id]} onChange={(e) => setNotes({ ...notes, [c.id]: e.target.value })} />
            </div>
          </li>))}
      </ol>
      <div className="space-y-2">
        <p className="font-medium">{l.photo}{evidenceRequired ? " *" : ""} {hasEvidence ? "✓" : ""}</p>
        <input ref={file} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} />
        <button type="button" className={btn2Cls} onClick={() => file.current?.click()} disabled={s.busy}>{l.upload}</button> <span className="text-sm text-[var(--muted)]">{photos.length}</span>
      </div>
      <Field label={l.comment}><textarea className={inputCls} rows={2} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
      <ErrorBox msg={s.error} />
      <button className={btnCls} disabled={s.busy} onClick={() => s.run(async () => {
        await api(`/api/practical/${assessmentId}/evaluate`, "POST", { results: criteria.map((c) => ({ criterionId: c.id, score: sc[c.id], note: notes[c.id] || undefined })), evidenceMediaIds: photos, comment: comment || undefined }, csrf); r.refresh(); })}>{l.submitEval}</button>
    </div>
  );
}

export function DecideForm({ l, csrf, assessmentId }: { l: L; csrf: string; assessmentId: string }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error); const [c, setC] = useState("");
  const go = (decision: string) => s.run(async () => { await api(`/api/practical/${assessmentId}/decide`, "POST", { decision, comment: c || undefined }, csrf); r.refresh(); });
  return (
    <div className="space-y-2">
      <input className={inputCls} placeholder={l.comment} value={c} onChange={(e) => setC(e.target.value)} /><ErrorBox msg={s.error} />
      <div className="flex gap-2"><button className={btnCls} disabled={s.busy} onClick={() => go("APPROVE")}>{l.pracApprove}</button><button className={btn2Cls} disabled={s.busy || c.trim().length < 5} onClick={() => go("SEND_BACK")}>{l.sendBack}</button></div>
    </div>
  );
}
export function RetrainButton({ l, csrf, assessmentId }: { l: L; csrf: string; assessmentId: string }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error);
  return <><button className={btnCls} disabled={s.busy} onClick={() => s.run(async () => { const x = await api<{ id: string }>(`/api/practical/${assessmentId}/retrain`, "POST", {}, csrf); r.push(`/learn/practical/${x.id}`); })}>{l.retrain}</button><ErrorBox msg={s.error} /></>;
}

// ───────── template editor (Studio) ─────────
import { LANGS } from "../lib/i18n/config.ts";
const AREAS = ["QUALITY", "SERVICE", "CLEANLINESS", "GENERAL", "PROFIT", "PEOPLE", "PROMOTION"];
export interface TplData { id?: string; code: string; area: string; passPct: number; evidenceRequired: boolean; countryId: string | null; status?: string; tr: Record<string, { title: string; instruction: string }>; criteria: { maxScore: number; isCritical: boolean; texts: Record<string, string> }[] }

export function TemplateEditor({ l, csrf, init, canEdit, canReview, canPublish }: { l: L; csrf: string; init: TplData; canEdit: boolean; canReview: boolean; canPublish: boolean }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error); const [t, setT] = useState(init); const [lang, setLang] = useState("en");
  const cur = t.tr[lang] ?? { title: "", instruction: "" };
  const payload = () => ({ code: t.code, area: t.area, passPct: t.passPct, evidenceRequired: t.evidenceRequired, countryId: t.countryId,
    translations: Object.fromEntries(Object.entries(t.tr).filter(([, v]) => v.title.trim()).map(([k, v]) => [k, { title: v.title, instruction: v.instruction || undefined }])),
    criteria: t.criteria.map((c) => ({ maxScore: c.maxScore, isCritical: c.isCritical, texts: Object.fromEntries(Object.entries(c.texts).filter(([, v]) => v.trim())) })) });
  const save = () => s.run(async () => { if (t.id) { await api(`/api/practical/templates/${t.id}`, "PUT", payload(), csrf); r.refresh(); } else { const x = await api<{ item: { id: string } }>("/api/practical/templates", "POST", payload(), csrf); r.push(`/studio/practical/${x.item.id}`); } });
  const step = (st: string) => s.run(async () => { await api(`/api/practical/templates/${t.id}`, "POST", { step: st }, csrf); r.refresh(); });
  const setC = (i: number, patch: Partial<TplData["criteria"][number]>) => setT({ ...t, criteria: t.criteria.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Code"><input className={inputCls} disabled={!canEdit || !!t.id} pattern="[A-Z0-9\-]{3,30}" value={t.code} onChange={(e) => setT({ ...t, code: e.target.value.toUpperCase() })} /></Field>
        <Field label="Area"><select className={inputCls} disabled={!canEdit} value={t.area} onChange={(e) => setT({ ...t, area: e.target.value })}>{AREAS.map((a) => <option key={a}>{a}</option>)}</select></Field>
        <Field label={l.passMark + " %"}><input className={inputCls} type="number" min={1} max={100} disabled={!canEdit} value={t.passPct} onChange={(e) => setT({ ...t, passPct: Number(e.target.value) })} /></Field>
        <label className="flex items-end gap-2 pb-2"><input type="checkbox" disabled={!canEdit} checked={t.evidenceRequired} onChange={(e) => setT({ ...t, evidenceRequired: e.target.checked })} />{l.photo}</label>
      </div>
      <div className="flex flex-wrap gap-2">{LANGS.map((lg) => <button key={lg} type="button" onClick={() => setLang(lg)} className={`rounded-lg border px-3 py-1 text-sm ${lg === lang ? "border-[var(--brand)] bg-[var(--hover)] font-semibold" : "border-[var(--line)]"}`}>{lg}{t.tr[lg]?.title ? " ✓" : ""}</button>)}</div>
      <Field label={l.courseTitle}><input dir={lang === "ar" ? "rtl" : "ltr"} className={inputCls} disabled={!canEdit} value={cur.title} onChange={(e) => setT({ ...t, tr: { ...t.tr, [lang]: { ...cur, title: e.target.value } } })} /></Field>
      <Field label="Instruction"><textarea dir={lang === "ar" ? "rtl" : "ltr"} className={inputCls} rows={2} disabled={!canEdit} value={cur.instruction} onChange={(e) => setT({ ...t, tr: { ...t.tr, [lang]: { ...cur, instruction: e.target.value } } })} /></Field>
      <ol className="space-y-2">{t.criteria.map((c, i) => (
        <li key={i} className="space-y-2 rounded-lg border border-[var(--line)] p-3">
          <input dir={lang === "ar" ? "rtl" : "ltr"} className={inputCls} disabled={!canEdit} placeholder={`${i + 1}.`} value={c.texts[lang] ?? ""} onChange={(e) => setC(i, { texts: { ...c.texts, [lang]: e.target.value } })} />
          <div className="flex flex-wrap items-center gap-3 text-sm"><label>{l.score} max <input className={inputCls + " w-20"} type="number" min={1} max={10} disabled={!canEdit} value={c.maxScore} onChange={(e) => setC(i, { maxScore: Number(e.target.value) })} /></label>
            <label className="flex items-center gap-1"><input type="checkbox" disabled={!canEdit} checked={c.isCritical} onChange={(e) => setC(i, { isCritical: e.target.checked })} />{l.critical}</label>
            {canEdit && t.criteria.length > 1 && <button type="button" onClick={() => setT({ ...t, criteria: t.criteria.filter((_, j) => j !== i) })}>✕</button>}</div>
        </li>))}</ol>
      {canEdit && <button type="button" className="text-sm underline" onClick={() => setT({ ...t, criteria: [...t.criteria, { maxScore: 1, isCritical: false, texts: {} }] })}>+</button>}
      <ErrorBox msg={s.error} />
      <div className="flex flex-wrap items-center gap-2">
        {canEdit && <button className={btnCls} disabled={s.busy} onClick={save}>{l.save}</button>}
        {t.id && t.status === "DRAFT" && canEdit && <button className={btn2Cls} disabled={s.busy} onClick={() => step("submit")}>{l.submit}</button>}
        {t.id && canReview && t.status === "IN_REVIEW" && <button className={btn2Cls} disabled={s.busy} onClick={() => step("approve")}>{l.approveStep}</button>}
        {t.id && canReview && (t.status === "IN_REVIEW" || t.status === "APPROVED") && <button className={btn2Cls} disabled={s.busy} onClick={() => step("reject")}>{l.reject}</button>}
        {t.id && canPublish && t.status === "APPROVED" && <button className={btnCls} disabled={s.busy} onClick={() => step("publish")}>{l.publish}</button>}
        {t.status && <span className="rounded bg-[var(--hover)] px-2 py-1 text-xs">{l.status}: {t.status}</span>}
      </div>
    </div>
  );
}
