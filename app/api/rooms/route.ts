import { body, errorResponse, json, rooms } from "@/lib/server/api";
import { getDm } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

/** Danh sách phòng của DM. */
export async function GET() {
  try { return json({ ok: true, rooms: await rooms.listRooms(await getDm()) }); }
  catch (e) { return errorResponse(e); }
}

/** DM tạo phòng: { scenarioId, title? } */
export async function POST(req: Request) {
  try {
    const b = await body(req, 10_000);
    return json({ ok: true, ...(await rooms.createRoom(await getDm(), String(b.scenarioId || ""), b.title)) });
  } catch (e) { return errorResponse(e); }
}
