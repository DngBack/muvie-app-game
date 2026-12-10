import { bearer, errorResponse, json, rooms } from "@/lib/server/api";
import { getDm } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

/** View của người xem (Bearer token người chơi, hoặc cookie DM). ?since=<version> → { unchanged } nếu chưa đổi. */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const token = bearer(req);
    const sinceRaw = new URL(req.url).searchParams.get("since");
    const since = sinceRaw !== null && /^\d+$/.test(sinceRaw) ? Number(sinceRaw) : null;
    const out = await rooms.view((await params).code, token ? { token } : { dm: await getDm() }, since);
    return json({ ok: true, ...out });
  } catch (e) { return errorResponse(e); }
}
