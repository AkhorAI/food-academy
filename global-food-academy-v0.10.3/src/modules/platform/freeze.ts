import { prisma, withScope } from "../../lib/db.ts";
import { AppError } from "../../lib/errors.ts";
import type { AuthContext } from "../../lib/security/session.ts";

export interface ControlState { globalFreeze: boolean; killSwitch: boolean; reason: string | null }
let cache: { at: number; v: ControlState } | undefined;

export async function getControlState(force = false): Promise<ControlState> {
  if (!force && cache && Date.now() - cache.at < 3000) return cache.v;
  const row = await prisma.systemControl.findUnique({ where: { id: 1 } });
  const v = { globalFreeze: row?.globalFreeze ?? false, killSwitch: row?.killSwitch ?? false, reason: row?.reason ?? null };
  cache = { at: Date.now(), v };
  return v;
}
export const invalidateControlCache = () => { cache = undefined; };

/** Every mutating service calls this first. Global-scope users (Owner) are never blocked. */
export async function assertNotFrozen(ctx: AuthContext, countryId?: string | null): Promise<void> {
  if (ctx.scope.isGlobal) return;
  const s = await getControlState();
  if (s.globalFreeze || s.killSwitch) throw new AppError("service_frozen", 503);
  if (countryId) {
    const c = await withScope(ctx.scope, (tx) => tx.country.findUnique({ where: { id: countryId }, select: { frozenAt: true } }));
    if (c?.frozenAt) throw new AppError("country_frozen", 503);
  }
}
