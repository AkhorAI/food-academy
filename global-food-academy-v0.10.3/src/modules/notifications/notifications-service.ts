import { z } from "zod";
import { withScope } from "../../lib/db.ts";
import { AppError } from "../../lib/errors.ts";
import type { AuthContext } from "../../lib/security/session.ts";

const gate = (ctx: AuthContext) => { if (ctx.gate !== "ok") throw new AppError("session_incomplete", 403); };

export async function listNotifications(ctx: AuthContext) {
  gate(ctx);
  return withScope(ctx.scope, async (tx) => {
    const rows = await tx.notification.findMany({ where: { userId: ctx.user.id }, orderBy: { createdAt: "desc" }, take: 100 });
    return rows.map((n) => ({ id: n.id, type: n.type, payload: n.payload as Record<string, unknown>, read: !!n.readAt, createdAt: n.createdAt }));
  });
}
export async function unreadCount(ctx: AuthContext): Promise<number> {
  gate(ctx);
  return withScope(ctx.scope, (tx) => tx.notification.count({ where: { userId: ctx.user.id, readAt: null } }));
}
/** Marks one notification (or all, when no id is given) as read. Only the owner's own rows are touched. */
export async function markRead(ctx: AuthContext, raw: unknown) {
  gate(ctx); const { id } = z.object({ id: z.string().min(8).max(64).optional() }).parse(raw ?? {});
  return withScope(ctx.scope, async (tx) => {
    await tx.notification.updateMany({ where: { userId: ctx.user.id, readAt: null, ...(id ? { id } : {}) }, data: { readAt: new Date() } });
    return { ok: true };
  });
}
