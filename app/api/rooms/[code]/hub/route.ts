import { errorResponse, json, rooms } from "@/lib/server/api";
import { getDm } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

/** Trang quản lý phòng của DM: ghế, online, trạng thái. */
export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  try { return json({ ok: true, ...(await rooms.hub((await params).code, await getDm())) }); }
  catch (e) { return errorResponse(e); }
}
