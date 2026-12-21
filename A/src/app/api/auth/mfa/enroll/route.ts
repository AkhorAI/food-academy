import { z } from "zod";
import { route } from "../../../../../lib/api.ts";
import { beginEnrollment, confirmEnrollment } from "../../../../../modules/identity/service.ts";

/** POST = start enrolment (returns secret + otpauth URI), PUT = confirm with a first code. */
export const POST = route({ auth: "any", gates: ["mfa_enroll", "ok"] }, async (r) => beginEnrollment(r.ctx!));

const confirm = z.object({ code: z.string().regex(/^\d{6}$/) });
export const PUT = route({ auth: "any", gates: ["mfa_enroll", "ok"] }, async (r) => {
  const { token, recoveryCodes } = await confirmEnrollment(r.ctx!, confirm.parse(r.body).code, r.meta);
  r.setSession(token);
  return { recoveryCodes };
});
