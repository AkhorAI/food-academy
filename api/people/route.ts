import { route } from "../../../lib/api.ts";
import { inviteUser, listPeople, peopleFormOptions } from "../../../modules/people/people-service.ts";

export const GET = route({ auth: "ok" }, async (r) => {
  const u = new URL(r.request.url);
  if (u.searchParams.get("options")) return peopleFormOptions(r.ctx!);
  return listPeople(r.ctx!, Object.fromEntries(u.searchParams));
});
export const POST = route({ auth: "ok" }, async (r) => inviteUser(r.ctx!, r.body, r.meta));
