import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { DuplicateError, type Profile, type RoomRow, type RoomSummary, type ScenarioRow, type SeatRow, type Store } from "./store";

let admin: SupabaseClient | null = null;

/** Client service role — chỉ dùng trên server. */
export function supabaseAdmin(): SupabaseClient {
  if (admin) return admin;
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Máy chủ chưa cấu hình SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY.");
  admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return admin;
}

function check<T>(res: { data: T; error: any }): T {
  if (res.error) throw res.error;
  return res.data;
}

const ROOM_COLUMNS = "id, code, scenario_id, dm_id, title, status, state, version, created_at, updated_at, ended_at";

/**
 * Bảng `scenarios` chỉ vài dòng và hầu như không đổi, nhưng được đọc ở trang chủ, màn chọn vai (làm mới mỗi 5 giây mỗi người),
 * trang quản lý phòng... → giữ trong bộ nhớ từng instance 60 giây, dùng chung một lượt truy vấn cho mọi lời gọi đồng thời.
 */
const SCENARIO_TTL_MS = 60_000;
let scenarioCache: { at: number; rows: Promise<ScenarioRow[]> } | null = null;
function allScenarios(): Promise<ScenarioRow[]> {
  const now = Date.now();
  if (scenarioCache && now - scenarioCache.at < SCENARIO_TTL_MS) return scenarioCache.rows;
  const rows = Promise.resolve(supabaseAdmin().from("scenarios").select("*").order("sort")).then((res) => check(res) as ScenarioRow[]);
  const entry = { at: now, rows };
  scenarioCache = entry;
  rows.catch(() => { if (scenarioCache === entry) scenarioCache = null; }); // lỗi thì không cache
  return rows;
}

export const supabaseStore: Store = {
  async scenarios() {
    return (await allScenarios()).filter((s) => s.active);
  },
  async scenario(id) {
    return (await allScenarios()).find((s) => s.id === id) ?? null;
  },
  async profile(userId) {
    return check(await supabaseAdmin().from("profiles").select("id, display_name, role, active").eq("id", userId).maybeSingle()) as Profile | null;
  },
  async getRoom(code) {
    return check(await supabaseAdmin().from("rooms").select(ROOM_COLUMNS).eq("code", code).maybeSingle()) as RoomRow | null;
  },
  async getRoomWithSeats(code) {
    const row = check(await supabaseAdmin().from("rooms").select(`${ROOM_COLUMNS}, room_seats(*)`).eq("code", code).maybeSingle()) as (RoomRow & { room_seats: SeatRow[] }) | null;
    if (!row) return null;
    const { room_seats, ...room } = row;
    return { room: room as RoomRow, seats: room_seats ?? [] };
  },
  async insertRoom(row) {
    const res = await supabaseAdmin().from("rooms").insert(row).select(ROOM_COLUMNS).single();
    if (res.error?.code === "23505") throw new DuplicateError("Mã phòng đã tồn tại.");
    return check(res) as RoomRow;
  },
  async commit(roomId, expectedVersion, state, status, seat) {
    const data = check(await supabaseAdmin().rpc("commit_room", {
      p_room: roomId, p_expected: expectedVersion, p_state: state, p_status: status, p_seat: seat,
    }));
    return typeof data === "number" ? data : null;
  },
  async seats(roomId) {
    return check(await supabaseAdmin().from("room_seats").select("*").eq("room_id", roomId)) as SeatRow[];
  },
  async touchSeat(roomId, seat) {
    check(await supabaseAdmin().from("room_seats").update({ last_seen: new Date().toISOString() }).eq("room_id", roomId).eq("seat", seat));
  },
  async deleteRoom(roomId) {
    check(await supabaseAdmin().from("rooms").delete().eq("id", roomId));
  },
  async listRooms(dmId) {
    let q = supabaseAdmin()
      .from("rooms")
      .select("id, code, scenario_id, dm_id, title, status, version, created_at, updated_at, ended_at, room_seats(count)")
      .order("created_at", { ascending: false })
      .limit(200);
    if (dmId) q = q.eq("dm_id", dmId);
    const rows = check(await q) as any[];
    return rows.map(({ room_seats, ...r }) => ({ ...r, seats_taken: room_seats?.[0]?.count ?? 0 })) as RoomSummary[];
  },
};
