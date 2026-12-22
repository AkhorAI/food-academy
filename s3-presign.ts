import { createHash, createHmac } from "node:crypto";

const hmac = (k: Buffer | string, d: string) => createHmac("sha256", k).update(d).digest();
const hex = (d: string) => createHash("sha256").update(d).digest("hex");
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

export interface PresignInput {
  method: "GET" | "PUT"; endpoint: string; bucket: string; key: string; region: string;
  accessKey: string; secretKey: string; expires: number; now?: Date; pathStyle?: boolean;
  contentType?: string;
}

/** AWS Signature V4 query-string presign (path-style by default — works for MinIO/R2/S3). */
export function presign(i: PresignInput): string {
  const u = new URL(i.endpoint);
  const now = i.now ?? new Date();
  const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = amz.slice(0, 8);
  const scope = `${date}/${i.region}/s3/aws4_request`;
  const path = (i.pathStyle ?? true ? `/${i.bucket}/` : "/") + i.key.split("/").map(enc).join("/");
  const host = i.pathStyle ?? true ? u.host : `${i.bucket}.${u.host}`;
  const headers = i.contentType ? "content-type;host" : "host";
  const q: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${i.accessKey}/${scope}`,
    "X-Amz-Date": amz,
    "X-Amz-Expires": String(i.expires),
    "X-Amz-SignedHeaders": headers,
  };
  const qs = Object.keys(q).sort().map((k) => `${enc(k)}=${enc(q[k])}`).join("&");
  const canonHeaders = (i.contentType ? `content-type:${i.contentType}\n` : "") + `host:${host}\n`;
  const canon = [i.method, path, qs, canonHeaders, headers, "UNSIGNED-PAYLOAD"].join("\n");
  const sts = ["AWS4-HMAC-SHA256", amz, scope, hex(canon)].join("\n");
  const k = hmac(hmac(hmac(hmac("AWS4" + i.secretKey, date), i.region), "s3"), "aws4_request");
  const sig = createHmac("sha256", k).update(sts).digest("hex");
  return `${u.protocol}//${host}${path}?${qs}&X-Amz-Signature=${sig}`;
}

export type MediaKind = "IMAGE" | "VIDEO" | "AUDIO" | "PDF";
/** Allow-list. No SVG / HTML / JS — they can carry scripts. */
export const UPLOAD_RULES: Record<string, { kind: MediaKind; maxBytes: number; ext: string[] }> = {
  "image/png": { kind: "IMAGE", maxBytes: 10e6, ext: ["png"] },
  "image/jpeg": { kind: "IMAGE", maxBytes: 10e6, ext: ["jpg", "jpeg"] },
  "image/webp": { kind: "IMAGE", maxBytes: 10e6, ext: ["webp"] },
  "video/mp4": { kind: "VIDEO", maxBytes: 300e6, ext: ["mp4"] },
  "video/webm": { kind: "VIDEO", maxBytes: 300e6, ext: ["webm"] },
  "audio/mpeg": { kind: "AUDIO", maxBytes: 50e6, ext: ["mp3"] },
  "audio/mp4": { kind: "AUDIO", maxBytes: 50e6, ext: ["m4a"] },
  "application/pdf": { kind: "PDF", maxBytes: 50e6, ext: ["pdf"] },
};

export function checkUpload(mime: string, size: number, fileName: string): boolean {
  const r = UPLOAD_RULES[mime];
  if (!r || !Number.isInteger(size) || size <= 0 || size > r.maxBytes) return false;
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  return r.ext.includes(ext);
}

/** Detect real type from the first bytes. */
export function sniffMime(b: Uint8Array): string | null {
  const s = (o: number, t: string) => t.split("").every((c, i) => b[o + i] === c.charCodeAt(0));
  if (b[0] === 0x89 && s(1, "PNG")) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (s(0, "RIFF") && s(8, "WEBP")) return "image/webp";
  if (s(0, "%PDF-")) return "application/pdf";
  if (s(4, "ftyp")) return s(8, "M4A") ? "audio/mp4" : "video/mp4";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm";
  if (s(0, "ID3") || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "audio/mpeg";
  return null;
}
export function mimeMatches(declared: string, sniffed: string | null): boolean {
  return sniffed === declared;
}
export function safeFileName(n: string): string {
  const base = n.split(/[\\/]/).pop() ?? "file";
  return base.replace(/^\.+/, "").replace(/[^\p{L}\p{N} ._-]/gu, "_").slice(0, 120) || "file";
}
