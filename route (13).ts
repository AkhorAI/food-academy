import { route } from "../../../../../lib/api.ts";
import * as s from "../../../../../modules/standards/standards-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ item: await s.getStandardEditor(r.ctx!, (await r.params()).id, new URL(r.request.url).searchParams.get("version") ?? undefined) }));
