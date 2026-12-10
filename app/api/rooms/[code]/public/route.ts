import { body, errorResponse, json, rooms } from "@/lib/server/api";

export const dynamic = "force-dynamic";

/** Thao tác không cần đăng nhập (vd. bạn bè trợ lực): { name, args } */
export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const b = await body(req, 10_000);
    return json({ ok: true, ...(await rooms.publicAct((await params).code, String(b.name || ""), b.args ?? {})) });
  } catch (e) { return errorResponse(e); }
}
