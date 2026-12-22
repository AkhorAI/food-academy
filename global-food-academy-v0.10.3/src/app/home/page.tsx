import { redirect } from "next/navigation";
import { requirePage } from "../../lib/page.ts";

/** Non-owner landing: everyone who is signed in learns first. */
export default async function Page() {
  await requirePage("ok");
  redirect("/learn");
}
