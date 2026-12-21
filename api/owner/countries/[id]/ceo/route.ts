import { route } from "../../../../../../lib/api.ts";
import { inviteCountryCeo } from "../../../../../../modules/org/owner-service.ts";

export const POST = route({ auth: "ok" }, async (r) => inviteCountryCeo(r.ctx!, (await r.params()).id, r.body, r.meta));
