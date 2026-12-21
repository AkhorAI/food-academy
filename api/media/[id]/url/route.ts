import { route } from "../../../../../lib/api.ts";
import * as m from "../../../../../modules/media/media-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ url: await m.signedMediaUrl(r.ctx!, (await r.params()).id) }));
