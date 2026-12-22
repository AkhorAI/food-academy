"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, ErrorBox, btnCls, useSubmit } from "./ui.tsx";
import { BlockView } from "./block-view.tsx";
import type { Block } from "../lib/content/blocks.ts";

type L = Record<string, string>;
const noErr: Record<string, string> = {};

/** Counts only time the tab is visible; the server independently caps credit by real elapsed time. */
export function LessonPlayer(p: { lessonId: string; courseId: string; blocks: Block[]; minSeconds: number; initialSeconds: number; completed: boolean; nextLessonId: string | null; usedFallback: boolean; csrf: string; l: L }) {
  const r = useRouter(); const s = useSubmit(noErr, p.l.error);
  const [seconds, setSeconds] = useState(p.initialSeconds); const [done, setDone] = useState(p.completed); const [courseDone, setCourseDone] = useState(false);
  const pending = useRef(0);
  useEffect(() => {
    if (done) return;
    const tick = setInterval(() => { if (document.visibilityState === "visible") { pending.current += 1; setSeconds((x) => x + 1); } }, 1000);
    const beat = setInterval(async () => {
      const n = pending.current; if (n === 0) return; pending.current = 0;
      try { await api(`/api/learn/lessons/${p.lessonId}/heartbeat`, "POST", { seconds: n }, p.csrf); } catch { pending.current += n; }
    }, 15000);
    return () => { clearInterval(tick); clearInterval(beat); };
  }, [done, p.lessonId, p.csrf]);

  const ready = seconds >= p.minSeconds;
  return (
    <div className="space-y-6">
      {p.usedFallback && <p className="rounded-lg bg-amber-500/10 p-3 text-sm">{p.l.fallback}</p>}
      <BlockView blocks={p.blocks} revealLabel={p.l.reveal} />
      <ErrorBox msg={s.error} />
      {done ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-semibold text-green-600">✓ {p.l.completed}</span>
          {courseDone && <span>{p.l.courseDone}</span>}
          {p.nextLessonId && <Link className={btnCls} href={`/learn/lessons/${p.nextLessonId}`}>{p.l.next}</Link>}
          <Link className="underline" href={`/learn/courses/${p.courseId}`}>{p.l.back}</Link>
        </div>
      ) : (
        <button className={btnCls} disabled={s.busy || !ready}
          onClick={() => s.run(async () => {
            // flush pending time first so the server sees it
            if (pending.current > 0) { const n = pending.current; pending.current = 0; await api(`/api/learn/lessons/${p.lessonId}/heartbeat`, "POST", { seconds: n }, p.csrf); }
            const res = await api<{ courseFinished: boolean }>(`/api/learn/lessons/${p.lessonId}/complete`, "POST", {}, p.csrf);
            setDone(true); setCourseDone(res.courseFinished); r.refresh();
          })}>{p.l.completeBtn}{!ready && ` (${Math.max(0, p.minSeconds - seconds)}s)`}</button>
      )}
    </div>
  );
}
