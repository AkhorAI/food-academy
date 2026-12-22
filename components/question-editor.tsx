"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, ErrorBox, Field, inputCls, btnCls, btn2Cls, useSubmit } from "./ui.tsx";
import { LANGS } from "../lib/i18n/config.ts";

type L = Record<string, string>;
const noErr: Record<string, string> = {};
const KEYS = ["A", "B", "C", "D", "E", "F"];
const AREAS = ["GENERAL", "QUALITY", "SERVICE", "CLEANLINESS", "PROFIT", "PEOPLE", "PROMOTION"];
export interface QData { id?: string; area: string; type: string; difficulty: number; sourceRef: string; countryId: string | null; status?: string; createdByMe?: boolean;
  options: { key: string; isCorrect: boolean }[]; tr: Record<string, { text: string; explanation: string; options: Record<string, string>; status?: string }> }
export const emptyQuestion = (countryId: string | null): QData => ({ area: "GENERAL", type: "SINGLE_CHOICE", difficulty: 1, sourceRef: "", countryId,
  options: [{ key: "A", isCorrect: true }, { key: "B", isCorrect: false }, { key: "C", isCorrect: false }, { key: "D", isCorrect: false }], tr: {} });

export function QuestionEditor({ l, csrf, init, canEdit, canReview, canPublish }: { l: L; csrf: string; init: QData; canEdit: boolean; canReview: boolean; canPublish: boolean }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error);
  const [q, setQ] = useState<QData>(init); const [lang, setLang] = useState("en");
  const cur = q.tr[lang] ?? { text: "", explanation: "", options: {} };
  const setTr = (patch: Partial<typeof cur>) => setQ({ ...q, tr: { ...q.tr, [lang]: { ...cur, ...patch } } });
  const setType = (type: string) => {
    if (type === "TRUE_FALSE") setQ({ ...q, type, options: [{ key: "A", isCorrect: true }, { key: "B", isCorrect: false }] });
    else setQ({ ...q, type, options: q.options.length < 3 ? emptyQuestion(q.countryId).options : q.options });
  };
  const toggle = (k: string) => setQ({ ...q, options: q.options.map((o) => (q.type === "MULTI_CHOICE" ? (o.key === k ? { ...o, isCorrect: !o.isCorrect } : o) : { ...o, isCorrect: o.key === k })) });

  function payload() {
    const translations: Record<string, unknown> = {};
    for (const [lg, t] of Object.entries(q.tr)) if (t.text.trim()) translations[lg] = { text: t.text, explanation: t.explanation || undefined, options: Object.fromEntries(q.options.map((o) => [o.key, t.options[o.key] ?? ""])) };
    return { area: q.area, type: q.type, difficulty: q.difficulty, sourceRef: q.sourceRef || undefined, countryId: q.countryId, options: q.options, translations };
  }
  const save = () => s.run(async () => {
    if (q.id) { await api(`/api/studio/questions/${q.id}`, "PUT", payload(), csrf); r.refresh(); }
    else { const x = await api<{ item: { id: string } }>("/api/studio/questions", "POST", payload(), csrf); r.push(`/studio/questions/${x.item.id}`); }
  });
  const step = (b: object) => s.run(async () => { await api(`/api/studio/questions/${q.id}`, "POST", b, csrf); r.refresh(); });

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Area"><select className={inputCls} disabled={!canEdit} value={q.area} onChange={(e) => setQ({ ...q, area: e.target.value })}>{AREAS.map((a) => <option key={a}>{a}</option>)}</select></Field>
        <Field label="Type"><select className={inputCls} disabled={!canEdit} value={q.type} onChange={(e) => setType(e.target.value)}><option>SINGLE_CHOICE</option><option>MULTI_CHOICE</option><option>TRUE_FALSE</option></select></Field>
        <Field label="Level"><select className={inputCls} disabled={!canEdit} value={q.difficulty} onChange={(e) => setQ({ ...q, difficulty: Number(e.target.value) })}><option>1</option><option>2</option><option>3</option></select></Field>
        <Field label="Source"><input className={inputCls} disabled={!canEdit} value={q.sourceRef} maxLength={200} onChange={(e) => setQ({ ...q, sourceRef: e.target.value })} /></Field>
      </div>
      <div className="flex flex-wrap gap-2">{LANGS.map((lg) => <button key={lg} type="button" onClick={() => setLang(lg)}
        className={`rounded-lg border px-3 py-1 text-sm ${lg === lang ? "border-[var(--brand)] bg-[var(--hover)] font-semibold" : "border-[var(--line)]"}`}>{lg}{q.tr[lg]?.text ? ` ✓${q.tr[lg].status ? ` ${q.tr[lg].status}` : ""}` : ""}</button>)}</div>
      <Field label={l.qText}><textarea dir={lang === "ar" ? "rtl" : "ltr"} className={inputCls} rows={3} disabled={!canEdit} value={cur.text} onChange={(e) => setTr({ text: e.target.value })} /></Field>
      <div className="space-y-2">
        {q.options.map((o) => (
          <div key={o.key} className="flex items-center gap-2">
            <input type={q.type === "MULTI_CHOICE" ? "checkbox" : "radio"} name="correct" title={l.qCorrect} disabled={!canEdit} checked={o.isCorrect} onChange={() => toggle(o.key)} />
            <b className="w-5">{o.key}</b>
            <input dir={lang === "ar" ? "rtl" : "ltr"} className={inputCls} placeholder={l.qOption} disabled={!canEdit} value={cur.options[o.key] ?? ""} onChange={(e) => setTr({ options: { ...cur.options, [o.key]: e.target.value } })} />
            {canEdit && q.type !== "TRUE_FALSE" && q.options.length > 2 && <button type="button" onClick={() => setQ({ ...q, options: q.options.filter((x) => x.key !== o.key) })}>✕</button>}
          </div>))}
        {canEdit && q.type !== "TRUE_FALSE" && q.options.length < 6 && <button type="button" className="text-sm underline" onClick={() => setQ({ ...q, options: [...q.options, { key: KEYS.find((k) => !q.options.some((o) => o.key === k))!, isCorrect: false }] })}>{l.qAdd}</button>}
      </div>
      <Field label={l.qExplain}><textarea dir={lang === "ar" ? "rtl" : "ltr"} className={inputCls} rows={2} disabled={!canEdit} value={cur.explanation} onChange={(e) => setTr({ explanation: e.target.value })} /></Field>
      <ErrorBox msg={s.error} />
      <div className="flex flex-wrap items-center gap-2">
        {canEdit && <button className={btnCls} disabled={s.busy} onClick={save}>{l.save}</button>}
        {q.id && q.status === "DRAFT" && canEdit && <button className={btn2Cls} disabled={s.busy} onClick={() => step({ step: "submit" })}>{l.submit}</button>}
        {q.id && canReview && q.status === "IN_REVIEW" && <button className={btn2Cls} disabled={s.busy} onClick={() => step({ step: "approve" })}>{l.approve}</button>}
        {q.id && canReview && (q.status === "IN_REVIEW" || q.status === "APPROVED") && <button className={btn2Cls} disabled={s.busy} onClick={() => step({ step: "reject" })}>{l.reject}</button>}
        {q.id && canPublish && q.status === "APPROVED" && <button className={btnCls} disabled={s.busy} onClick={() => step({ step: "publish" })}>{l.publish}</button>}
        {q.id && canReview && q.tr[lang]?.text && q.tr[lang].status !== "REVIEWED" && q.tr[lang].status !== "APPROVED" &&
          <button className={btn2Cls} disabled={s.busy} onClick={() => s.run(async () => { await api(`/api/studio/questions/${q.id}`, "POST", { lang, status: "REVIEWED" }, csrf); r.refresh(); })}>{l.reviewed}</button>}
        {q.status && <span className="rounded bg-[var(--hover)] px-2 py-1 text-xs">{l.status}: {q.status}</span>}
      </div>
    </div>
  );
}

export function QuizCreate({ l, csrf, courses }: { l: L; csrf: string; courses: { id: string; label: string }[] }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error);
  const [f, setF] = useState({ code: "", courseId: courses[0]?.id ?? "", pass: 80, minutes: "", max: "", count: "" });
  const num = (v: string) => (v === "" ? null : Number(v));
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); s.run(async () => {
      const x = await api<{ item: { id: string } }>("/api/studio/quizzes", "POST", { code: f.code, courseId: f.courseId, passScorePct: f.pass, timeLimitSec: f.minutes ? Number(f.minutes) * 60 : null, maxAttempts: num(f.max), questionCount: num(f.count) }, csrf);
      r.push(`/studio/quizzes/${x.item.id}`); }); }}>
      <Field label="Code"><input className={inputCls} required pattern="[A-Z0-9\-]{3,30}" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} /></Field>
      <Field label=" "><select className={inputCls} value={f.courseId} onChange={(e) => setF({ ...f, courseId: e.target.value })}>{courses.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>
      <Field label={l.passScore}><input className={inputCls + " w-24"} type="number" min={1} max={100} value={f.pass} onChange={(e) => setF({ ...f, pass: Number(e.target.value) })} /></Field>
      <Field label={l.timeLimit}><input className={inputCls + " w-24"} type="number" min={1} value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} /></Field>
      <Field label={l.qMax}><input className={inputCls + " w-24"} type="number" min={1} value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} /></Field>
      <Field label={l.qCount}><input className={inputCls + " w-24"} type="number" min={1} value={f.count} onChange={(e) => setF({ ...f, count: e.target.value })} /></Field>
      <button className={btnCls} disabled={s.busy}>{l.create}</button><div className="w-full"><ErrorBox msg={s.error} /></div>
    </form>
  );
}

export function QuizQuestions({ l, csrf, quizId, status, candidates, selected }: { l: L; csrf: string; quizId: string; status: string; candidates: { id: string; code: string; area: string; text: string }[]; selected: string[] }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error); const [sel, setSel] = useState(new Set(selected)); const locked = status === "PUBLISHED";
  return (
    <div className="space-y-3"><ErrorBox msg={s.error} />
      <ul className="max-h-96 divide-y divide-[var(--line)] overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--card)]">
        {candidates.map((c) => <li key={c.id}><label className="flex items-start gap-2 p-2"><input type="checkbox" className="mt-1" disabled={locked} checked={sel.has(c.id)}
          onChange={() => setSel((x) => { const n = new Set(x); n.has(c.id) ? n.delete(c.id) : n.add(c.id); return n; })} /><span><code className="text-xs">{c.code}</code> {c.text}</span></label></li>)}
      </ul>
      {!locked && <div className="flex gap-2"><button className={btnCls} disabled={s.busy} onClick={() => s.run(async () => { await api(`/api/studio/quizzes/${quizId}/questions`, "POST", { questionIds: [...sel] }, csrf); r.refresh(); })}>{l.save} ({sel.size})</button>
        <button className={btn2Cls} disabled={s.busy} onClick={() => s.run(async () => { await api(`/api/studio/quizzes/${quizId}/publish`, "POST", {}, csrf); r.refresh(); })}>{l.publish}</button></div>}
    </div>
  );
}
