"use client";
import { useEffect, useState } from "react";
import { api } from "./api-client.ts";
import type { Block } from "../lib/content/blocks.ts";

/** Media is fetched through a short-lived signed URL. All text is rendered as React text nodes — never as HTML. */
function Media({ id, kind, alt, caption }: { id: string; kind: "image" | "video" | "audio" | "pdf"; alt?: string; caption?: string }) {
  const [url, setUrl] = useState<string | null>(null); const [failed, setFailed] = useState(false);
  useEffect(() => { api<{ url: string }>(`/api/media/${id}/url`, "GET").then((r) => setUrl(r.url)).catch(() => setFailed(true)); }, [id]);
  if (failed) return <p className="text-sm text-[var(--muted)]">⚠︎ media</p>;
  if (!url) return <div className="h-24 animate-pulse rounded-lg bg-[var(--hover)]" />;
  return (
    <figure className="space-y-1">
      {kind === "image" && <img src={url} alt={alt ?? ""} className="max-h-[28rem] rounded-lg" />}
      {kind === "video" && <video src={url} controls className="w-full rounded-lg" />}
      {kind === "audio" && <audio src={url} controls className="w-full" />}
      {kind === "pdf" && <a href={url} target="_blank" rel="noopener noreferrer" className="inline-block rounded-lg border border-[var(--line)] px-3 py-2 hover:bg-[var(--hover)]">PDF ↗</a>}
      {caption && <figcaption className="text-sm text-[var(--muted)]">{caption}</figcaption>}
    </figure>
  );
}

const TONE = { info: "border-blue-500/40 bg-blue-500/10", warning: "border-amber-500/50 bg-amber-500/10", danger: "border-red-500/50 bg-red-500/10" } as const;

function Reveal({ prompt, answer, label }: { prompt: string; answer: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2 rounded-lg border border-[var(--line)] p-3">
      <p className="font-medium whitespace-pre-wrap">{prompt}</p>
      {open ? <p className="whitespace-pre-wrap text-[var(--brand)]">{answer}</p> : <button type="button" className="text-sm underline" onClick={() => setOpen(true)}>{label}</button>}
    </div>
  );
}
function Checklist({ items }: { items: string[] }) {
  const [done, setDone] = useState<Set<number>>(new Set());
  return (
    <ul className="space-y-1">
      {items.map((it, i) => (
        <li key={i}><label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={done.has(i)}
          onChange={() => setDone((s) => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n; })} /><span>{it}</span></label></li>
      ))}
    </ul>
  );
}

export function BlockView({ blocks, revealLabel }: { blocks: Block[]; revealLabel: string }) {
  return (
    <div className="space-y-4 leading-relaxed">
      {blocks.map((b, i) => {
        switch (b.type) {
          case "heading": return <h2 key={i} className="pt-2 text-xl font-bold">{b.text}</h2>;
          case "text": return <p key={i} className="whitespace-pre-wrap">{b.text}</p>;
          case "list": { const L = b.ordered ? "ol" : "ul"; return <L key={i} className={`ms-6 space-y-1 ${b.ordered ? "list-decimal" : "list-disc"}`}>{b.items.map((x, j) => <li key={j}>{x}</li>)}</L>; }
          case "callout": return <div key={i} className={`rounded-lg border p-3 whitespace-pre-wrap ${TONE[b.tone]}`}>{b.text}</div>;
          case "image": return <Media key={i} id={b.mediaId} kind="image" alt={b.alt} />;
          case "video": case "audio": case "pdf": return <Media key={i} id={b.mediaId} kind={b.type} caption={b.caption} />;
          case "checklist": return <Checklist key={i} items={b.items} />;
          case "reveal": return <Reveal key={i} prompt={b.prompt} answer={b.answer} label={revealLabel} />;
        }
      })}
    </div>
  );
}
