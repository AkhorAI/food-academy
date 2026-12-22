import { route } from "../../../../lib/api.ts";
import { getPerson } from "../../../../modules/people/people-service.ts";

export const GET = route({ auth: "ok" }, async (r) => getPerson(r.ctx!, (await r.params()).id));
