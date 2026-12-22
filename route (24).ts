import { route } from "../../../../lib/api.ts";
import * as m from "../../../../modules/media/media-service.ts";

export const POST = route({ auth: "ok" }, async (r) => m.confirmUpload(r.ctx!, r.body, r.meta));
