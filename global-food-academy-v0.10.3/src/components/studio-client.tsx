"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ErrorBox, Field, inputCls, btnCls, btn2Cls, useSubmit } from "./ui.tsx";
import { LANGS } from "../lib/i18n/config.ts";
import type { Block } from "../lib/content/blocks.ts";

type L = Record<string, string>;
const noErr: Record<string, string> = {};

export function CourseCreate({ l, csrf, countries }: { l: L; csrf: string; countries: { id: string | null; label: string }[] }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error);
  const [slug, setSlug] = useState(""); const [title, setTitle] = useState(""); const [countryId, setCountryId] = useState<string>(countries[0]?.id ?? "");
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); s.run(async () => { await api("/api/studio/courses", "POST", { slug, title, countryId: countryId || null }, csrf); setSlug(""); setTitle(""); r.refresh(); }); }}>
      <Field label={l.slug}><input className={inputCls} required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={slug} onChange={(e) => setSlug(e.target.value)} /></Field>
      <Field label={l.courseTitle}><input className={inputCls} required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label=" "><select className={inputCls} value={countryId} onChange={(e) => setCountryId(e.target.value)}>{countries.map((c) => <option key={c.id ?? ""} value={c.id ?? ""}>{c.label}</option>)}</select></Field>
      <button className={btnCls} disabled={s.busy}>{l.create}</button>
      <div className="w-full"><ErrorBox msg={s.error} /></div>
    </form>
  );
}

/** Course-level actions: publish/archive, add module. */
export function CourseActions({ l, csrf, courseId, status }: { l: L; csrf: string; courseId: string; status: string }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error); const [name, setName] = useState(""); const [slug, setSlug] = useState("");
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="rounded bg-[var(--hover)] px-2 py-1 text-xs">{l.status}: {status}</span>
        {status !== "PUBLISHED" && <button className={btnCls} disabled={s.busy} onClick={() => s.run(async () => { await api(`/api/studio/courses/${courseId}`, "POST", { status: "PUBLISHED" }, csrf); r.refresh(); })}>{l.publish}</button>}
      </div>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); s.run(async () => { await api("/api/studio/modules", "POST", { courseId, slug, title: name }, csrf); setName(""); setSlug(""); r.refresh(); }); }}>
        <Field label={l.slug}><input className={inputCls} required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={slug} onChange={(e) => setSlug(e.target.value)} /></Field>
        <Field label={l.courseTitle}><input className={inputCls} required value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <button className={btn2Cls} disabled={s.busy}>{l.addModule}</button>
      </form>
      <ErrorBox msg={s.error} />
    </div>
  );
}

export function LessonAdd({ l, csrf, moduleId }: { l: L; csrf: string; moduleId: string }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error); const [title, setTitle] = useState(""); const [slug, setSlug] = useState("");
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); s.run(async () => { await api("/api/studio/lessons", "POST", { moduleId, slug, title }, csrf); setTitle(""); setSlug(""); r.refresh(); }); }}>
      <input className={inputCls + " max-w-40"} placeholder={l.slug} required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={slug} onChange={(e) => setSlug(e.target.value)} />
      <input className={inputCls + " max-w-64"} placeholder={l.courseTitle} required value={title} onChange={(e) => setTitle(e.target.value)} />
      <button className={btn2Cls} disabled={s.busy}>{l.addLesson}</button>
      <ErrorBox msg={s.error} />
    </form>
  );
}

/** "Opens only after the previous lesson" toggle (writes LessonPrerequisite; the server rejects cycles). */
export function SequentialToggle({ l, csrf, lessonId, prevId, on }: { l: L; csrf: string; lessonId: string; prevId: string; on: boolean }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error);
  return (
    <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={on} disabled={s.busy}
      onChange={(e) => s.run(async () => { await api(`/api/studio/lessons/${lessonId}`, "POST", { action: "prereq", requiresId: prevId, on: e.target.checked }, csrf); r.refresh(); })} />{l.sequential}
      {s.error && <span className="text-red-500">{s.error}</span>}</label>
  );
}

const NEW: Record<string, () => Block> = {
  heading: () => ({ type: "heading", text: "" }), text: () => ({ type: "text", text: "" }),
  list: () => ({ type: "list", ordered: false, items: [""] }), callout: () => ({ type: "callout", tone: "info", text: "" }),
  checklist: () => ({ type: "checklist", items: [""] }), reveal: () => ({ type: "reveal", prompt: "", answer: "" }),
  image: () => ({ type: "image", mediaId: "", alt: "" }), video: () => ({ type: "video", mediaId: "" }),
  audio: () => ({ type: "audio", mediaId: "" }), pdf: () => ({ type: "pdf", mediaId: "" }),
};
const ACCEPT: Record<string, string> = { image: "image/png,image/jpeg,image/webp", video: "video/mp4,video/webm", audio: "audio/mpeg,audio/mp4", pdf: "application/pdf" };

interface Tr { lang: string; title: string; blocks: Block[]; status: string }
export function LessonEditor(p: { l: L; csrf: string; versionId: string; status: string; canEdit: boolean; canReview: boolean; canPublish: boolean; fallbackLang: string; countryId: string | null;
  translations: Tr[]; coverage: Record<string, number>; reviewNote: string | null; base?: string }) {
  const r = useRouter(); const s = useSubmit(noErr, p.l.error); const base = p.base ?? "/api/studio/versions";
  const [lang, setLang] = useState(p.fallbackLang);
  const initial = (lg: string): Tr => p.translations.find((t) => t.lang === lg) ?? { lang: lg, title: "", blocks: [], status: "DRAFT" };
  const [cur, setCur] = useState<Tr>(initial(lang));
  const [note, setNote] = useState(""); const [msg, setMsg] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null); const uploadIdx = useRef<number>(-1);
  const edit = p.canEdit;

  const pick = (lg: string) => { setLang(lg); setCur(initial(lg)); setMsg(null); };
  const setBlock = (i: number, b: Block) => setCur((c) => ({ ...c, blocks: c.blocks.map((x, j) => (j === i ? b : x)) }));
  const move = (i: number, d: number) => setCur((c) => { const a = [...c.blocks]; const j = i + d; if (j < 0 || j >= a.length) return c; [a[i], a[j]] = [a[j], a[i]]; return { ...c, blocks: a }; });
  const del = (i: number) => setCur((c) => ({ ...c, blocks: c.blocks.filter((_, j) => j !== i) }));
  const copyStructure = () => {
    const src = p.translations.find((t) => t.lang === p.fallbackLang); if (!src) return;
    setCur((c) => ({ ...c, blocks: src.blocks.map((b) => JSON.parse(JSON.stringify(b)) as Block) })); // keep media; text is translated by hand
  };
  const save = () => s.run(async () => { await api(`${base}/${p.versionId}/translation`, "POST", { lang, title: cur.title, blocks: cur.blocks }, p.csrf); setMsg("✓"); r.refresh(); });
  const step = (a: string, body: object = {}) => s.run(async () => { await api(`${base}/${p.versionId}/${a}`, "POST", body, p.csrf); r.refresh(); });

  async function upload(f: File, i: number) {
    await s.run(async () => {
      const up = await api<{ url: string; token: string; headers: Record<string, string> }>("/api/media/upload", "POST", { fileName: f.name, mimeType: f.type, size: f.size, countryId: p.countryId }, p.csrf);
      const put = await fetch(up.url, { method: "PUT", headers: up.headers, body: f });
      if (!put.ok) throw new Error("put");
      const c = await api<{ id: string }>("/api/media/confirm", "POST", { token: up.token }, p.csrf);
      setCur((cc) => ({ ...cc, blocks: cc.blocks.map((x, j) => (j === i && "mediaId" in x ? { ...x, mediaId: c.id } : x)) }));
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {LANGS.map((lg) => (
          <button key={lg} type="button" onClick={() => pick(lg)} className={`rounded-lg border px-3 py-1 text-sm ${lg === lang ? "border-[var(--brand)] bg-[var(--hover)] font-semibold" : "border-[var(--line)]"}`}>
            {lg}{p.translations.find((t) => t.lang === lg) ? ` · ${Math.round((p.coverage[lg] ?? 0) * 100)}%` : ""}
          </button>
        ))}
        <span className="ms-auto rounded bg-[var(--hover)] px-2 py-1 text-xs">{p.l.status}: {p.status}</span>
      </div>
      {p.reviewNote && <p className="rounded-lg bg-amber-500/10 p-3 text-sm">{p.reviewNote}</p>}
      {!edit && <p className="text-sm text-[var(--muted)]">{p.l.readOnly}</p>}

      <Field label={p.l.courseTitle}><input className={inputCls} dir={lang === "ar" ? "rtl" : "ltr"} disabled={!edit} value={cur.title} onChange={(e) => setCur({ ...cur, title: e.target.value })} /></Field>
      {edit && lang !== p.fallbackLang && <button type="button" className={btn2Cls} onClick={copyStructure}>{p.l.copyStructure}</button>}

      <input ref={file} type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f && uploadIdx.current >= 0) void upload(f, uploadIdx.current); e.target.value = ""; }} />
      <ol className="space-y-3">
        {cur.blocks.map((b, i) => (
          <li key={i} className="space-y-2 rounded-lg border border-[var(--line)] p-3">
            <div className="flex items-center justify-between text-xs text-[var(--muted)]"><span>{b.type}</span>
              {edit && <span className="flex gap-1"><button type="button" onClick={() => move(i, -1)}>↑</button><button type="button" onClick={() => move(i, 1)}>↓</button><button type="button" onClick={() => del(i)}>✕</button></span>}</div>
            <BlockFields b={b} edit={edit} rtl={lang === "ar"} onChange={(nb) => setBlock(i, nb)}
              onUpload={() => { uploadIdx.current = i; if (file.current) { file.current.accept = ACCEPT[b.type] ?? ""; file.current.click(); } }} uploadLabel={p.l.upload} />
          </li>
        ))}
      </ol>
      {edit && (
        <div className="flex flex-wrap gap-2">
          {Object.keys(NEW).map((k) => <button key={k} type="button" className={btn2Cls} onClick={() => setCur((c) => ({ ...c, blocks: [...c.blocks, NEW[k]()] }))}>+ {k}</button>)}
        </div>
      )}

      <ErrorBox msg={s.error} />
      <div className="flex flex-wrap items-center gap-2">
        {edit && <button className={btnCls} disabled={s.busy} onClick={save}>{p.l.save}</button>}{msg}
        {p.status === "DRAFT" && p.canEdit && <button className={btn2Cls} disabled={s.busy} onClick={() => step("submit")}>{p.l.submit}</button>}
        {p.canReview && p.status === "IN_REVIEW" && <button className={btn2Cls} disabled={s.busy} onClick={() => step("approve")}>{p.l.approve}</button>}
        {p.canPublish && p.status === "APPROVED" && <button className={btnCls} disabled={s.busy} onClick={() => step("publish")}>{p.l.publish}</button>}
        {p.canReview && cur.status !== "REVIEWED" && cur.status !== "APPROVED" && p.translations.some((t) => t.lang === lang) &&
          <button className={btn2Cls} disabled={s.busy} onClick={() => s.run(async () => { await api(`${base}/${p.versionId}/translation-status`, "POST", { lang, status: "REVIEWED" }, p.csrf); r.refresh(); })}>{p.l.reviewed}</button>}
      </div>
      {p.canReview && (p.status === "IN_REVIEW" || p.status === "APPROVED") && (
        <div className="flex flex-wrap items-end gap-2"><input className={inputCls + " max-w-md"} placeholder={p.l.note} value={note} onChange={(e) => setNote(e.target.value)} />
          <button className={btn2Cls} disabled={s.busy || note.trim().length < 5} onClick={() => step("reject", { note })}>{p.l.reject}</button></div>
      )}
    </div>
  );
}

export function NewVersionButton({ l, csrf, lessonId }: { l: L; csrf: string; lessonId: string }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error);
  return <><button className={btnCls} disabled={s.busy} onClick={() => s.run(async () => { await api(`/api/studio/lessons/${lessonId}`, "POST", { action: "new-version" }, csrf); r.refresh(); })}>{l.newVersion}</button><ErrorBox msg={s.error} /></>;
}

function ListEditor({ items, onChange, disabled }: { items: string[]; onChange: (v: string[]) => void; disabled: boolean }) {
  return (
    <div className="space-y-1">
      {items.map((it, i) => <div key={i} className="flex gap-1"><input className={inputCls} disabled={disabled} value={it} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
        {!disabled && <button type="button" onClick={() => onChange(items.filter((_, j) => j !== i))}>✕</button>}</div>)}
      {!disabled && <button type="button" className="text-sm underline" onClick={() => onChange([...items, ""])}>+</button>}
    </div>
  );
}

function BlockFields({ b, edit, rtl, onChange, onUpload, uploadLabel }: { b: Block; edit: boolean; rtl: boolean; onChange: (b: Block) => void; onUpload: () => void; uploadLabel: string }) {
  const dir = rtl ? "rtl" : "ltr"; const dis = !edit;
  switch (b.type) {
    case "heading": return <input dir={dir} className={inputCls} disabled={dis} value={b.text} onChange={(e) => onChange({ ...b, text: e.target.value })} />;
    case "text": return <textarea dir={dir} className={inputCls} rows={4} disabled={dis} value={b.text} onChange={(e) => onChange({ ...b, text: e.target.value })} />;
    case "callout": return <div className="space-y-2"><select className={inputCls} disabled={dis} value={b.tone} onChange={(e) => onChange({ ...b, tone: e.target.value as "info" })}><option>info</option><option>warning</option><option>danger</option></select>
      <textarea dir={dir} className={inputCls} rows={3} disabled={dis} value={b.text} onChange={(e) => onChange({ ...b, text: e.target.value })} /></div>;
    case "list": return <div className="space-y-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={dis} checked={b.ordered} onChange={(e) => onChange({ ...b, ordered: e.target.checked })} />1. 2. 3.</label><ListEditor disabled={dis} items={b.items} onChange={(items) => onChange({ ...b, items })} /></div>;
    case "checklist": return <ListEditor disabled={dis} items={b.items} onChange={(items) => onChange({ ...b, items })} />;
    case "reveal": return <div className="space-y-2"><input dir={dir} className={inputCls} disabled={dis} value={b.prompt} onChange={(e) => onChange({ ...b, prompt: e.target.value })} /><textarea dir={dir} className={inputCls} rows={2} disabled={dis} value={b.answer} onChange={(e) => onChange({ ...b, answer: e.target.value })} /></div>;
    case "image": case "video": case "audio": case "pdf": return (
      <div className="space-y-2">
        <div className="flex items-center gap-2"><code className="text-xs">{b.mediaId || "—"}</code>{edit && <button type="button" className={btn2Cls} onClick={onUpload}>{uploadLabel}</button>}</div>
        {b.type === "image" ? <input dir={dir} className={inputCls} placeholder="alt" disabled={dis} value={b.alt} onChange={(e) => onChange({ ...b, alt: e.target.value })} />
          : <input dir={dir} className={inputCls} placeholder="caption" disabled={dis} value={b.caption ?? ""} onChange={(e) => onChange({ ...b, caption: e.target.value })} />}
      </div>);
  }
}

/** Position → course programme matrix (Owner / global Training Manager). */
export function ProgramsMatrix({ l, csrf, positions, courses, selected }: { l: L; csrf: string; positions: { id: string; label: string }[]; courses: { id: string; title: string }[]; selected: string[] }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error); const sel = new Set(selected);
  return (
    <div className="space-y-2"><ErrorBox msg={s.error} />
      <div className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--card)]">
        <table className="w-full text-sm"><thead><tr><th className="p-2 text-start" />{courses.map((c) => <th key={c.id} className="p-2 text-start font-medium">{c.title}</th>)}</tr></thead>
          <tbody>{positions.map((p) => (
            <tr key={p.id} className="border-t border-[var(--line)]"><td className="p-2 font-medium">{p.label}</td>
              {courses.map((c) => <td key={c.id} className="p-2"><input type="checkbox" disabled={s.busy} checked={sel.has(`${p.id}:${c.id}`)}
                onChange={(e) => s.run(async () => { await api(`/api/programs/${e.target.checked ? "set" : "remove"}`, "POST", { positionId: p.id, courseId: c.id }, csrf); r.refresh(); })} /></td>)}
            </tr>))}</tbody></table>
      </div>
    </div>
  );
}
