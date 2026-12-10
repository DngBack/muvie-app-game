import "server-only";
import { NextResponse } from "next/server";
import { GameError } from "../scenarios/types";
import { createRoomService } from "./rooms";
import { supabaseStore } from "./supabaseStore";

export const rooms = createRoomService(supabaseStore);

export const json = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

/** Chuyển lỗi thành JSON: lỗi luật chơi giữ nguyên thông báo, lỗi khác ẩn chi tiết. */
export function errorResponse(error: unknown) {
  if (error instanceof GameError) return json({ ok: false, error: error.message, code: error.code }, error.status);
  console.error(error);
  const e = error as { code?: string; message?: string };
  if (["PGRST202", "PGRST205", "42P01", "42703", "42883"].includes(e?.code ?? "")) {
    return json({ ok: false, error: "Cơ sở dữ liệu chưa được khởi tạo. Hãy chạy supabase/migrations/0001_platform.sql." }, 503);
  }
  if (e?.message?.includes("SUPABASE")) return json({ ok: false, error: e.message }, 503);
  return json({ ok: false, error: "Máy chủ đang gặp sự cố. Vui lòng thử lại." }, 500);
}

export function bearer(req: Request) {
  return req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() || null;
}

export async function body(req: Request, limit = 800_000): Promise<any> {
  const text = await req.text();
  if (text.length > limit) throw new GameError("Dữ liệu quá lớn.", 413);
  try { return text ? JSON.parse(text) : {}; } catch { throw new GameError("Dữ liệu không hợp lệ.", 400); }
}
