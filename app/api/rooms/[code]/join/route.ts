import { body, errorResponse, json, rooms } from "@/lib/server/api";

export const dynamic = "force-dynamic";

/** Người chơi nhận / vào lại vai: { seat, name, token? } → { token } */
export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const b = await body(req, 10_000);
    const out = await rooms.join((await params).code, String(b.seat || ""), String(b.name || ""), typeof b.token === "string" ? b.token : null);
    return json({ ok: true, ...out });
  } catch (e) { return errorResponse(e); }
}
