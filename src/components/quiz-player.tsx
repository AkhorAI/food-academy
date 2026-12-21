"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ErrorBox, btnCls, useSubmit } from "./ui.tsx";

type L = Record<string, string>;
const noErr: Record<string, string> = {};
export interface PlayQ { id: string; type: string; text: string; options: { id: string; text: string }[]; selected: string[] }

/** Answers are autosaved to the server on every change; grading happens only on the server after submit. */
export function QuizPlayer(p: { attemptId: string; questions: PlayQ[]; secondsLeft: number | null; csrf: string; l: L }) {
  const r = useRouter(); const s = useSubmit(noErr, p.l.error);
  const [sel, setSel] = useState<Record<string, string[]>>(Object.fromEntries(p.questions.map((q) => [q.id, q.selected])));
  const [left, setLeft] = useState<number | null>(p.secondsLeft); const sent = useRef(false);

  async function submit() {
    if (sent.current) return; sent.current = true;
    await s.run(async () => { await api(`/api/quiz/attempts/${p.attemptId}/submit`, "POST", {}, p.csrf); r.refresh(); });
    sent.current = false;
  }
  useEffect(() => {
    if (left === null) return;
    const t = setInterval(() => setLeft((x) => (x === null ? x : Math.max(0, x - 1))), 1000);
    return () => clearInterval(t);
  }, [left === null]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (left === 0) void submit(); }, [left]); // eslint-disable-line react-hooks/exhaustive-deps

  function pick(q: PlayQ, optionId: string) {
    const cur = sel[q.id] ?? [];
    const next = q.type === "MULTI_CHOICE" ? (cur.includes(optionId) ? cur.filter((x) => x !== optionId) : [...cur, optionId]) : [optionId];
    setSel({ ...sel, [q.id]: next });
    api(`/api/quiz/attempts/${p.attemptId}/answer`, "POST", { attemptQuestionId: q.id, optionIds: next }, p.csrf).catch(() => s.run(async () => { throw new Error("save"); }));
  }
  const mm = left === null ? null : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  return (
    <div className="space-y-6">
      {mm && <p className={`sticky top-0 z-10 rounded-lg bg-[var(--card)] p-2 text-center font-mono ${left! < 60 ? "text-red-500" : ""}`}>{p.l.timeLeft}: {mm}</p>}
      {p.questions.map((q, i) => (
        <fieldset key={q.id} className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--card)] p-4">
          <legend className="px-1 font-semibold">{i + 1}. {q.text}</legend>
          {q.type === "MULTI_CHOICE" && <p className="text-xs text-[var(--muted)]">{p.l.multiHint}</p>}
          {q.options.map((o) => (
            <label key={o.id} className="flex cursor-pointer items-start gap-2 rounded-lg p-2 hover:bg-[var(--hover)]">
              <input className="mt-1" type={q.type === "MULTI_CHOICE" ? "checkbox" : "radio"} name={q.id} checked={(sel[q.id] ?? []).includes(o.id)} onChange={() => pick(q, o.id)} />
              <span>{o.text}</span>
            </label>
          ))}
        </fieldset>
      ))}
      <ErrorBox msg={s.error} />
      <button className={btnCls} disabled={s.busy} onClick={() => { if (confirm(p.l.confirm)) void submit(); }}>{p.l.submit}</button>
    </div>
  );
}

export function StartQuiz({ quizId, label, csrf, l }: { quizId: string; label: string; csrf: string; l: L }) {
  const r = useRouter(); const s = useSubmit(noErr, l.error);
  return <span><button className={btnCls} disabled={s.busy} onClick={() => s.run(async () => { const x = await api<{ attemptId: string }>(`/api/quiz/${quizId}/start`, "POST", {}, csrf); r.push(`/learn/attempts/${x.attemptId}`); })}>{label}</button><ErrorBox msg={s.error} /></span>;
}
