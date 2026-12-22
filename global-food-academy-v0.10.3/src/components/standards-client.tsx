"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, ErrorBox, Field, inputCls, btnCls, btn2Cls, useSubmit } from "./ui.tsx";

type L = Record<string, string>;
const noErr: Record<string, string> = {};
const TYPES = ["SOP", "QSC", "FOOD_SAFETY", "CLEANING", "PRODUCT_PREPARATION", "SERVICE", "EQUIPMENT"];
const AREAS = ["GENERAL", "QUALITY", "SERVICE", "CLEANLINESS", "PROFIT", "PEOPLE", "PROMOTION"];

export function AckButton({ versionId, csrf, l }: { versionId: string; csrf: string; l: L }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error);
  return <div className="space-y-2"><button className={btnCls} disabled={s.busy} onClick={() => s.run(async () => { await api(`/api/standards/versions/${versionId}/ack`, "POST", {}, csrf); r.refresh(); })}>{l.ack}</button><ErrorBox msg={s.error} /></div>;
}

export function StandardCreate({ l, csrf, countries }: { l: L; csrf: string; countries: { id: string | null; label: string }[] }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error);
  const [f, setF] = useState({ code: "", title: "", type: "SOP", area: "GENERAL", countryId: countries[0]?.id ?? "" });
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); s.run(async () => {
      const x = await api<{ item: { standardId: string } }>("/api/standards", "POST", { code: f.code, title: f.title, type: f.type, area: f.area, countryId: f.countryId || null }, csrf);
      r.push(`/studio/standards/${x.item.standardId}`); }); }}>
      <Field label="Code"><input className={inputCls} required pattern="[A-Z0-9\-]{3,40}" placeholder="FS-TEMP-001" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} /></Field>
      <Field label={l.courseTitle}><input className={inputCls} required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
      <Field label={l.type}><select className={inputCls} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{TYPES.map((t) => <option key={t} value={t}>{l[`type.${t}`] ?? t}</option>)}</select></Field>
      <Field label="Area"><select className={inputCls} value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })}>{AREAS.map((t) => <option key={t}>{t}</option>)}</select></Field>
      <Field label=" "><select className={inputCls} value={f.countryId} onChange={(e) => setF({ ...f, countryId: e.target.value })}>{countries.map((c) => <option key={c.id ?? ""} value={c.id ?? ""}>{c.label}</option>)}</select></Field>
      <button className={btnCls} disabled={s.busy}>{l.create}</button><div className="w-full"><ErrorBox msg={s.error} /></div>
    </form>
  );
}

/** Effective date (required before publishing) + "new version" for already published standards. */
export function StandardMeta({ l, csrf, versionId, standardId, status, effectiveFrom, canWrite, isLatestPublished }: { l: L; csrf: string; versionId: string; standardId: string; status: string; effectiveFrom: string | null; canWrite: boolean; isLatestPublished: boolean }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error); const [d, setD] = useState(effectiveFrom ? effectiveFrom.slice(0, 10) : "");
  return (
    <div className="space-y-2">
      {canWrite && (status === "DRAFT" || status === "APPROVED") && (
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); s.run(async () => { await api(`/api/standards/versions/${versionId}/meta`, "POST", { effectiveFrom: d }, csrf); r.refresh(); }); }}>
          <Field label={l.effectiveDate}><input type="date" className={inputCls} required value={d} onChange={(e) => setD(e.target.value)} /></Field><button className={btn2Cls} disabled={s.busy}>{l.save}</button></form>)}
      {isLatestPublished && canWrite && <button className={btnCls} disabled={s.busy} onClick={() => s.run(async () => { const x = await api<{ versionId: string }>(`/api/standards/${standardId}`, "POST", { action: "new-version" }, csrf); r.push(`/studio/standards/${standardId}?version=${x.versionId}`); })}>{l.newVersion}</button>}
      <ErrorBox msg={s.error} />
    </div>
  );
}
