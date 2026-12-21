import { redirect } from "next/navigation";
import { canUseOrg, getAuth, isOwnerCtx, pathForGate } from "../lib/page.ts";

export default async function Index() {
  const ctx = await getAuth();
  redirect(ctx ? pathForGate(ctx.gate, isOwnerCtx(ctx), canUseOrg(ctx)) : "/login");
}
