import { route } from "../../../../../lib/api.ts";
import * as s from "../../../../../modules/standards/standards-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ item: await s.ackReport(r.ctx!, (await r.params()).id) }));
