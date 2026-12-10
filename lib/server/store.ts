import type { RoomStatus } from "../scenarios/types";

export interface RoomRow {
  id: string;
  code: string;
  scenario_id: string;
  dm_id: string;
  title: string | null;
  status: RoomStatus;
  state: any;
  version: number;
  created_at: string;
  updated_at: string;
  ended_at: string | null;
}

export type RoomSummary = Omit<RoomRow, "state"> & { seats_taken: number };

export interface SeatRow {
  room_id: string;
  seat: string;
  player_name: string;
  token_hash: string | null;
  joined_at: string;
  last_seen: string | null;
}

export interface Profile {
  id: string;
  display_name: string;
  role: "dm" | "admin";
  active: boolean;
}

export interface ScenarioRow {
  id: string;
  title: string;
  tagline: string | null;
  synopsis: string | null;
  genre: string;
  players_label: string | null;
  players: number;
  duration_label: string | null;
  difficulty: number | null;
  poster_url: string | null;
  sort: number;
  active: boolean;
}

export type SeatOp =
  | { op: "claim"; seat: string; name: string; token_hash: string }
  | { op: "release"; seat: string }
  | { op: "remove"; seat: string };

/** Lỗi trùng khóa (mã phòng đã tồn tại). */
export class DuplicateError extends Error {}

export interface Store {
  scenarios(): Promise<ScenarioRow[]>;
  scenario(id: string): Promise<ScenarioRow | null>;
  profile(userId: string): Promise<Profile | null>;
  getRoom(code: string): Promise<RoomRow | null>;
  /** Phòng + toàn bộ ghế trong MỘT lượt truy vấn (đường nóng của mọi request). */
  getRoomWithSeats(code: string): Promise<{ room: RoomRow; seats: SeatRow[] } | null>;
  /** Ném DuplicateError nếu trùng mã phòng. */
  insertRoom(row: Pick<RoomRow, "code" | "scenario_id" | "dm_id" | "title" | "status" | "state">): Promise<RoomRow>;
  /** Ghi state + thao tác ghế trong một giao dịch. Trả về version mới, null nếu version đã đổi. */
  commit(roomId: string, expectedVersion: number, state: any, status: RoomStatus | null, seat: SeatOp | null): Promise<number | null>;
  seats(roomId: string): Promise<SeatRow[]>;
  touchSeat(roomId: string, seat: string): Promise<void>;
  deleteRoom(roomId: string): Promise<void>;
  /** dmId = null: tất cả phòng (admin). */
  listRooms(dmId: string | null): Promise<RoomSummary[]>;
}
