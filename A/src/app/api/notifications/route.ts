import { route } from "../../../lib/api.ts";
import * as n from "../../../modules/notifications/notifications-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ items: await n.listNotifications(r.ctx!), unread: await n.unreadCount(r.ctx!) }));
export const POST = route({ auth: "ok" }, async (r) => n.markRead(r.ctx!, r.body));
