import { bearer, body, errorResponse, json, rooms } from "@/lib/server/api";
import { getDm } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

/** Thao tác trong game: { name, args }. Tên bắt đầu bằng "room." là thao tác nền tảng của DM. */
export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const b = await body(req);
    const token = bearer(req);
    const out = await rooms.act((await params).code, token ? { token } : { dm: await getDm() }, String(b.name || ""), b.args ?? {});
    return json({ ok: true, ...out });
  } catch (e) { return errorResponse(e); }
}
