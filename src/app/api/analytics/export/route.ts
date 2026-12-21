import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { loadSession, SESSION_COOKIE } from "../../../../lib/security/session.ts";
import { metricsCsv } from "../../../../modules/analytics/analytics-service.ts";

/** GET → CSV download. Same scope rules as the page; errors are generic. */
export async function GET(request: Request) {
  const ctx = await loadSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!ctx || ctx.gate !== "ok") return NextResponse.json({ error: { code: "unauthorized" } }, { status: 401 });
  try {
    const csv = await metricsCsv(ctx, Object.fromEntries(new URL(request.url).searchParams));
    return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="restaurants.csv"', "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  } catch { return NextResponse.json({ error: { code: "forbidden" } }, { status: 403 }); }
}
