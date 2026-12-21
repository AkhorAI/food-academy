import { PrismaClient, type Prisma } from "@prisma/client";
import type { ScopeCtx } from "./rbac/scope.ts";

const g = globalThis as unknown as { __prisma?: PrismaClient };
export const prisma: PrismaClient = g.__prisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") g.__prisma = prisma;

export type Tx = Prisma.TransactionClient;

/**
 * Runs `fn` in a transaction whose PostgreSQL session variables carry the caller's country scope.
 * Row-Level Security policies (prisma/sql/02_rls.sql) read these variables, so even a buggy query
 * cannot return rows from another country. set_config(..., true) = transaction-local.
 */
export async function withScope<T>(scope: ScopeCtx, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.is_global', ${scope.isGlobal ? "on" : "off"}, true), set_config('app.country_ids', ${scope.countryIds.join(",")}, true)`;
      return fn(tx);
    },
    { timeout: 15_000 },
  );
}
