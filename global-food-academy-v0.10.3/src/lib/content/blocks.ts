import { AppError } from "../errors.ts";

/** Lesson content is a list of typed blocks. Text is PLAIN TEXT only (rendered as React text nodes, never HTML). */
export type Block =
  | { type: "heading"; text: string }
  | { type: "text"; text: string }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "callout"; tone: "info" | "warning" | "danger"; text: string }
  | { type: "image"; mediaId: string; alt: string }
  | { type: "video"; mediaId: string; caption?: string }
  | { type: "audio"; mediaId: string; caption?: string }
  | { type: "pdf"; mediaId: string; caption?: string }
  | { type: "checklist"; items: string[] }
  | { type: "reveal"; prompt: string; answer: string };

export const MAX_BLOCKS = 400;
const MAX_TEXT = 8000;
const MAX_ITEMS = 100;
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

const bad = (path: string) => new AppError("invalid_blocks", 400, { path });

function str(v: unknown, path: string, max = MAX_TEXT, allowEmpty = false): string {
  if (typeof v !== "string") throw bad(path);
  if (v.length > max) throw bad(path);
  if (!allowEmpty && v.trim() === "") throw bad(path);
  return v;
}
function items(v: unknown, path: string): string[] {
  if (!Array.isArray(v) || v.length > MAX_ITEMS) throw bad(path);
  return v.map((x, i) => str(x, `${path}[${i}]`, 1000));
}
function mid(v: unknown, path: string): string {
  if (typeof v !== "string" || !ID_RE.test(v)) throw bad(path);
  return v;
}

/** Whitelists fields and drops everything unknown. Throws AppError("invalid_blocks"). */
export function validateBlocks(input: unknown, opts: { allowEmpty?: boolean } = {}): Block[] {
  if (!Array.isArray(input)) throw bad("blocks");
  if (input.length > MAX_BLOCKS) throw bad("blocks");
  if (input.length === 0 && !opts.allowEmpty) throw bad("blocks");
  return input.map((raw, i): Block => {
    const p = `blocks[${i}]`;
    if (!raw || typeof raw !== "object") throw bad(p);
    const b = raw as Record<string, unknown>;
    switch (b.type) {
      case "heading": return { type: "heading", text: str(b.text, p + ".text", 300) };
      case "text": return { type: "text", text: str(b.text, p + ".text") };
      case "list": return { type: "list", ordered: b.ordered === true, items: items(b.items, p + ".items") };
      case "callout": {
        if (b.tone !== "info" && b.tone !== "warning" && b.tone !== "danger") throw bad(p + ".tone");
        return { type: "callout", tone: b.tone, text: str(b.text, p + ".text") };
      }
      case "image": return { type: "image", mediaId: mid(b.mediaId, p + ".mediaId"), alt: str(b.alt, p + ".alt", 300, true) };
      case "video": case "audio": case "pdf": {
        const out: any = { type: b.type, mediaId: mid(b.mediaId, p + ".mediaId") };
        if (b.caption !== undefined && b.caption !== "") out.caption = str(b.caption, p + ".caption", 300);
        return out;
      }
      case "checklist": return { type: "checklist", items: items(b.items, p + ".items") };
      case "reveal": return { type: "reveal", prompt: str(b.prompt, p + ".prompt", 1000), answer: str(b.answer, p + ".answer", 2000) };
      default: throw bad(p + ".type");
    }
  });
}

export function plainTextOf(blocks: Block[]): string {
  const parts: string[] = [];
  for (const b of blocks) {
    if (b.type === "heading" || b.type === "text" || b.type === "callout") parts.push(b.text);
    else if (b.type === "list" || b.type === "checklist") parts.push(...b.items);
    else if (b.type === "reveal") parts.push(b.prompt, b.answer);
    else if ("caption" in b && b.caption) parts.push(b.caption);
  }
  return parts.join("\n");
}

export function wordCount(blocks: Block[]): number {
  const t = plainTextOf(blocks).trim();
  return t ? t.split(/\s+/).length : 0;
}
export function hasContent(blocks: Block[]): boolean { return blocks.length > 0 && wordCount(blocks) + blocks.filter((b) => "mediaId" in b).length > 0; }

export function mediaIdsOf(blocks: Block[]): string[] {
  return [...new Set(blocks.flatMap((b) => ("mediaId" in b ? [b.mediaId] : [])))];
}

/** Share of the source-language blocks that have a counterpart (by index) in the target language. 0..1 */
export function translationCoverage(source: Block[], target: Block[]): number {
  if (source.length === 0) return 1;
  let ok = 0;
  for (let i = 0; i < source.length; i++) {
    const t = target[i];
    if (t && t.type === source[i].type && (!("text" in t) || t.text.trim() !== "")) ok++;
  }
  return ok / source.length;
}
