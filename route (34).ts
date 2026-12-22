import { route } from "../../../../lib/api.ts";
import { getOrgTree } from "../../../../modules/org/org-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ items: await getOrgTree(r.ctx!) }));
