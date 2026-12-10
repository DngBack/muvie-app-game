import { NextResponse } from "next/server";
import { ghPage } from "@/lib/server/ghPages";
import { supabaseStore } from "@/lib/server/supabaseStore";

export const dynamic = "force-dynamic";

/** /g/ganhhatohop/<mã>/dm | play | help */
export async function GET(req: Request, { params }: { params: Promise<{ code: string; as: string }> }) {
  const { code, as } = await params;
  if (!/^\d{8}$/.test(code) || !["dm", "play", "help"].includes(as)) return new NextResponse("Không tìm thấy trang.", { status: 404 });
  let room = null;
  try { room = await supabaseStore.getRoom(code); } catch (e) { console.error(e); return new NextResponse("Máy chủ chưa sẵn sàng.", { status: 503 }); }
  if (!room) return NextResponse.redirect(new URL(as === "dm" ? "/dm" : `/join/${code}`, req.url));
  if (room.scenario_id !== "ganhhatohop") return NextResponse.redirect(new URL(`/g/${room.scenario_id}/${code}/${as}`, req.url));
  if (as === "help") return ghPage("help", { code, as: "public" });
  if (as === "dm") return ghPage("dm", { code, as: "dm", exitUrl: `/dm/rooms/${code}` }, true);
  return ghPage("play", { code, as: "player", exitUrl: "/" }, true);
}
