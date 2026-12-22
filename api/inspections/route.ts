import { route } from "../../../lib/api.ts";
import * as s from "../../../modules/inspection/inspection-service.ts";
export const GET = route({ auth: "ok" }, async (r) => ({ items: await s.listInspections(r.ctx!), options: await s.inspectOptions(r.ctx!) }));
export const POST = route({ auth: "ok" }, async (r) => ({ item: await s.startInspection(r.ctx!, r.body, r.meta) }));
