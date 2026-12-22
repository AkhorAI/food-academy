import type { Prisma, PrismaClient } from "@prisma/client";

export interface AuditEntry {
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  countryId?: string | null;
  restaurantId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  before?: unknown;
  after?: unknown;
}

type Db = PrismaClient | Prisma.TransactionClient;
const j = (v: unknown) => (v === undefined || v === null ? null : JSON.stringify(v));

/** Append through the SECURITY DEFINER function: the hash chain is computed inside PostgreSQL. */
export async function audit(db: Db, e: AuditEntry): Promise<void> {
  await db.$queryRaw`SELECT audit_append(${e.actorId ?? null}, ${e.action}, ${e.entityType}, ${e.entityId ?? null},
    ${e.countryId ?? null}, ${e.restaurantId ?? null}, ${e.ip ?? null}, ${e.userAgent ?? null},
    ${j(e.before)}::jsonb, ${j(e.after)}::jsonb)`;
}
