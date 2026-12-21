import { z } from "zod";
import { route } from "../../../../../../lib/api.ts";
import { setRegionArchived } from "../../../../../../modules/org/org-service.ts";

const body = z.object({ archive: z.boolean(), reason: z.string() });
/** archive:true = archive, archive:false = restore. */
export const POST = route({ auth: "ok" }, async (r) => { const b = body.parse(r.body); return { item: await setRegionArchived(r.ctx!, (await r.params()).id, b.archive, b.reason, r.meta) }; });
