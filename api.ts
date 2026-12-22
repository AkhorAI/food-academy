import { NextResponse } from "next/server";
import { cookies, headers } from "next/headers";
import { ZodError } from "zod";
import { AppError } from "./errors.ts";
import { getEnv } from "./env.ts";
import { loadSession, SESSION_COOKIE, cookieOptions, type AuthContext, type ClientMeta } from "./security/session.ts";
import { originAllowed, verifyCsrf } from "./security/csrf.ts";
import type { SessionGate } from "./security/session-state.ts";

export interface RouteOpts {
  /** none = public endpoint; any = valid session in any gate (e.g. MFA, enrolment); ok = fully authenticated */
  auth: "none" | "any" | "ok";
  /** Required for every state-changing request when a session exists. */
  csrf?: boolean;
  /** Gate(s) accepted when auth = "any". */
  gates?: SessionGate[];
}

export interface Req { params: () => Promise<Record<string, string>>; ctx: AuthContext | null; meta: ClientMeta; body: unknown; request: Request; setSession: (token: string) => void; clearSession: () => void }

export function route(opts: RouteOpts, fn: (r: Req) => Promise<unknown>) {
  return async (request: Request, segment: { params: Promise<any> }): Promise<Response> => {
    let newToken: string | undefined; let clear = false;
    try {
      const h = await headers();
      const meta: ClientMeta = { ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip"), userAgent: h.get("user-agent") };
      const mutating = !["GET", "HEAD", "OPTIONS"].includes(request.method);
      if (mutating && !originAllowed(request.headers.get("origin"), request.headers.get("referer"), getEnv().APP_ORIGIN)) throw new AppError("bad_origin", 403);

      const ctx = await loadSession((await cookies()).get(SESSION_COOKIE)?.value);
      if (opts.auth !== "none") {
        if (!ctx) throw new AppError("unauthorized", 401);
        if (opts.auth === "ok" && ctx.gate !== "ok") throw new AppError("session_incomplete", 403, { gate: ctx.gate });
        if (opts.auth === "any" && opts.gates && !opts.gates.includes(ctx.gate)) throw new AppError("wrong_session_state", 403, { gate: ctx.gate });
      }
      if (mutating && ctx && opts.csrf !== false && !verifyCsrf(ctx.session.id, request.headers.get("x-csrf-token"), getEnv().APP_SECRET)) throw new AppError("bad_csrf", 403);

      const body = mutating ? await request.json().catch(() => ({})) : {};
      const out = await fn({ params: async () => (await segment?.params) ?? {}, ctx, meta, body, request, setSession: (t) => { newToken = t; }, clearSession: () => { clear = true; } });
      const res = NextResponse.json(out ?? { ok: true });
      if (newToken) res.cookies.set(SESSION_COOKIE, newToken, cookieOptions());
      if (clear) res.cookies.set(SESSION_COOKIE, "", { ...cookieOptions(), maxAge: 0 });
      res.headers.set("Cache-Control", "no-store");
      return res;
    } catch (e) {
      if (e instanceof AppError) {
        const res = NextResponse.json({ error: { code: e.code, details: e.details } }, { status: e.status });
        const retry = (e.details as { retryAfterSec?: number } | undefined)?.retryAfterSec;
        if (e.status === 429 && retry) res.headers.set("Retry-After", String(retry));
        return res;
      }
      if (e instanceof ZodError) return NextResponse.json({ error: { code: "validation_error", details: e.flatten() } }, { status: 422 });
      console.error("unhandled", e); // never leak internals to the client
      return NextResponse.json({ error: { code: "internal_error" } }, { status: 500 });
    }
  };
}
