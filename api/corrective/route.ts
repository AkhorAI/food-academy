import { route } from "../../../lib/api.ts";
import * as s from "../../../modules/inspection/inspection-service.ts";
export const GET = route({ auth: "ok" }, async (r) => ({ items: await s.listCorrective(r.ctx!, Object.fromEntries(new URL(r.request.url).searchParams)) }));
