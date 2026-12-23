import { PrismaClient, type Prisma } from "@prisma/client";
import type { ScopeCtx } from "./rbac/scope.ts";
import { runtimeDbUrl } from "./db-url.ts";

const building = process.env.NEXT_PHASE === "phase-production-build";
function urlOrBuildPlaceholder(): string | undefined {
  try { return runtimeDbUrl(); } catch (e) { if (building) return undefined; throw e; } // a missing URL must not break "next build"
}

const g = globalThis as unknown as { __prisma?: PrismaClient };
export const prisma: PrismaClient = g.__prisma ?? new PrismaClient({ datasourceUrl: urlOrBuildPlaceholder() });
if (process.env.NODE_ENV !== "production") g.__prisma = prisma;
if (process.env.NODE_ENV === "production" && !building && !process.env.APP_DATABASE_URL?.trim())
  console.error("[security] APP_DATABASE_URL is not set: the app is using DATABASE_URL, which may bypass Row-Level Security. Set APP_DATABASE_URL to the restricted academy_app role.");

if (process.env.NODE_ENV === "production" && !building) {
  try {
    const u = new URL(runtimeDbUrl());
    const which = process.env.APP_DATABASE_URL?.trim() ? "APP_DATABASE_URL" : "DATABASE_URL";
    // Never prints the password: only where the app connects and as whom.
    console.info("[db] using " + which + " user=" + decodeURIComponent(u.username) + " host=" + u.hostname + " port=" + (u.port || "5432") + " db=" + u.pathname.slice(1) + " passwordLength=" + decodeURIComponent(u.password).length + " params=" + [...u.searchParams.keys()].join(","));
  } catch (e) { console.error("[db] connection string problem: " + (e as Error).message); }
}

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
