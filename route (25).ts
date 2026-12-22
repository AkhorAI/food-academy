import { route } from "../../../../lib/api.ts";
import * as m from "../../../../modules/media/media-service.ts";

export const POST = route({ auth: "ok" }, async (r) => m.requestUpload(r.ctx!, r.body));
