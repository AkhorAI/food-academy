import { z } from "zod";
import { route } from "../../../../../../lib/api.ts";
import { archiveCountry } from "../../../../../../modules/org/owner-service.ts";

const body = z.object({ reason: z.string().min(10).max(500) });

export const POST = route({ auth: "ok" }, async (r) => ({ item: await archiveCountry(r.ctx!, (await r.params()).id, body.parse(r.body).reason, r.meta) }));
