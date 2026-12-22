import { route } from "../../../lib/api.ts";
import * as q from "../../../modules/qsc/qsc-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ items: await q.qscOverview(r.ctx!) }));
