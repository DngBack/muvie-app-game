import { errorResponse, json, rooms } from "@/lib/server/api";
import { getDm } from "@/lib/server/auth";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ code: string }> };

/** Thông tin công khai cho màn chọn vai. */
export async function GET(_req: Request, { params }: Ctx) {
  try { return json({ ok: true, ...(await rooms.publicInfo((await params).code)) }); }
  catch (e) { return errorResponse(e); }
}

/** DM xóa phòng (xóa luôn ghế và dữ liệu game). */
export async function DELETE(_req: Request, { params }: Ctx) {
  try { return json(await rooms.deleteRoom((await params).code, await getDm())); }
  catch (e) { return errorResponse(e); }
}
