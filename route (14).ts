import { route } from "../../../../lib/api.ts";
import * as s from "../../../../modules/standards/standards-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ items: await s.listStandardsAdmin(r.ctx!) }));
