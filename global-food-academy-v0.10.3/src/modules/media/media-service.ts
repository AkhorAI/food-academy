import { z } from "zod";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../../lib/db.ts";
import { audit } from "../../lib/audit.ts";
import { AppError, forbidden } from "../../lib/errors.ts";
import { can } from "../../lib/rbac/permissions.ts";
import { getEnv } from "../../lib/env.ts";
import type { AuthContext, ClientMeta } from "../../lib/security/session.ts";
import { signToken, verifyToken } from "../../lib/security/signed-token.ts";
import { checkUpload, mimeMatches, presign, safeFileName, sniffMime, UPLOAD_RULES } from "../../lib/storage/s3-presign.ts";

const reqSchema = z.object({ fileName: z.string().min(1).max(200), mimeType: z.string().max(100), size: z.number().int().positive(), countryId: z.string().min(8).max(64).nullable().default(null) });
const confirmSchema = z.object({ token: z.string().min(20).max(2000) });

function s3() {
  const e = getEnv();
  if (!e.S3_ENDPOINT || !e.S3_BUCKET || !e.S3_ACCESS_KEY || !e.S3_SECRET_KEY) throw new AppError("storage_not_configured", 503);
  return { ...e, S3_ENDPOINT: e.S3_ENDPOINT, S3_BUCKET: e.S3_BUCKET, S3_ACCESS_KEY: e.S3_ACCESS_KEY, S3_SECRET_KEY: e.S3_SECRET_KEY };
}

/** Step 1: validate the request and hand out a short-lived presigned PUT URL. No DB row is created yet. */
export async function requestUpload(ctx: AuthContext, raw: unknown) {
  if (ctx.gate !== "ok") throw new AppError("session_incomplete", 403);
  const i = reqSchema.parse(raw);
  if (!can(ctx.grants, "content:write", { countryId: i.countryId })) throw forbidden();
  if (!checkUpload(i.mimeType, i.size, i.fileName)) throw new AppError("upload_rejected", 400);
  const e = s3();
  const ext = i.fileName.split(".").pop()!.toLowerCase();
  const storageKey = `media/${i.countryId ?? "global"}/${randomBytes(16).toString("hex")}.${ext}`;
  const url = presign({ method: "PUT", endpoint: e.S3_PUBLIC_ENDPOINT ?? e.S3_ENDPOINT, bucket: e.S3_BUCKET, key: storageKey, region: e.S3_REGION,
    accessKey: e.S3_ACCESS_KEY, secretKey: e.S3_SECRET_KEY, expires: 600, contentType: i.mimeType });
  const token = signToken({ k: storageKey, m: i.mimeType, s: i.size, n: safeFileName(i.fileName), c: i.countryId, u: ctx.user.id }, e.APP_SECRET, 900);
  return { url, token, headers: { "Content-Type": i.mimeType } };
}

async function getObject(storageKey: string, range?: string): Promise<Response> {
  const e = s3();
  const url = presign({ method: "GET", endpoint: e.S3_ENDPOINT, bucket: e.S3_BUCKET, key: storageKey, region: e.S3_REGION, accessKey: e.S3_ACCESS_KEY, secretKey: e.S3_SECRET_KEY, expires: 60 });
  return fetch(url, range ? { headers: { Range: range } } : undefined);
}

/** Step 2: verify what actually landed in the bucket (size + magic bytes + hash) before creating the MediaAsset. */
export async function confirmUpload(ctx: AuthContext, raw: unknown, meta: ClientMeta) {
  if (ctx.gate !== "ok") throw new AppError("session_incomplete", 403);
  const { token } = confirmSchema.parse(raw);
  const p = verifyToken<{ k: string; m: string; s: number; n: string; c: string | null; u: string }>(token, getEnv().APP_SECRET);
  if (!p || p.u !== ctx.user.id) throw new AppError("upload_token_invalid", 400);
  if (!can(ctx.grants, "content:write", { countryId: p.c })) throw forbidden();
  const existing = await prisma.mediaAsset.findUnique({ where: { storageKey: p.k } });
  if (existing) return { id: existing.id };

  const res = await getObject(p.k);
  if (!res.ok) throw new AppError("upload_rejected", 400);
  const buf = Buffer.from(await res.arrayBuffer());
  const rule = UPLOAD_RULES[p.m];
  if (!rule || buf.length !== p.s || buf.length > rule.maxBytes || !mimeMatches(p.m, sniffMime(buf.subarray(0, 16)))) throw new AppError("upload_rejected", 400);

  const asset = await prisma.$transaction(async (tx) => {
    const a = await tx.mediaAsset.create({ data: { kind: rule.kind, storageKey: p.k, mimeType: p.m, sizeBytes: BigInt(buf.length),
      sha256: createHash("sha256").update(buf).digest("hex"), originalName: p.n, uploadedById: ctx.user.id, countryId: p.c } });
    await audit(tx, { actorId: ctx.user.id, action: "media.upload", entityType: "MediaAsset", entityId: a.id, countryId: p.c, ip: meta.ip, userAgent: meta.userAgent, after: { mime: p.m, size: buf.length } });
    return a;
  });
  return { id: asset.id };
}

/** Short-lived signed GET for a media asset. Access: global asset → any signed-in user; country asset → same country only. */
export async function signedMediaUrl(ctx: AuthContext, mediaId: string): Promise<string> {
  if (ctx.gate !== "ok") throw new AppError("session_incomplete", 403);
  const a = await prisma.mediaAsset.findUnique({ where: { id: mediaId } });
  const visible = a && (a.countryId === null || ctx.scope.isGlobal || ctx.scope.countryIds.includes(a.countryId));
  if (!a || !visible) throw new AppError("not_found", 404);
  const e = s3();
  return presign({ method: "GET", endpoint: e.S3_PUBLIC_ENDPOINT ?? e.S3_ENDPOINT, bucket: e.S3_BUCKET, key: a.storageKey, region: e.S3_REGION, accessKey: e.S3_ACCESS_KEY, secretKey: e.S3_SECRET_KEY, expires: 300 });
}
