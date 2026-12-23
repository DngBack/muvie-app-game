/**
 * Giao diện chung mà mỗi kịch bản (engine) phải cài đặt.
 * Engine chỉ chạy trên server: nhận state JSON của phòng, biến đổi tại chỗ, và sinh "view" riêng cho từng người xem.
 * Nền tảng lo phần còn lại: tạo phòng, ghế/token, đăng nhập lại, khóa version, realtime, lưu/xóa phòng.
 */

export type RoomStatus = "lobby" | "playing" | "ended";

export type Viewer = { kind: "dm" } | { kind: "player"; seat: string };

/** Một vai người chơi có thể nhận. */
export interface SeatDef {
  id: string;
  name: string;
  subtitle?: string;
  avatar?: string;
  color?: string;
}

/** Trạng thái ghế do nền tảng quản lý, truyền vào engine khi cần. */
export interface SeatState {
  seat: string;
  playerName: string;
  claimed: boolean; // đang có thiết bị giữ vai
  online: boolean; // thiết bị hoạt động trong ~45 giây gần nhất
  lastSeen: number | null; // ms
  joinedAt: number; // ms
}

export interface EngineContext {
  code: string;
  roomId: string;
  title: string | null;
  createdAt: number; // ms
  seats: SeatState[];
}

export interface ActResult {
  /** Dữ liệu trả riêng cho người gọi (vd. kết quả chấm đáp án). */
  result?: unknown;
  /** false = thao tác chỉ đọc, không cần ghi phòng. Mặc định: có ghi. */
  changed?: boolean;
}

export interface ScenarioEngine<S = any> {
  id: string;
  seats: SeatDef[];
  createState(ctx: { code: string; title: string | null }): S;
  /** Người chơi nhận vai lần đầu. Ném GameError để từ chối. */
  join(state: S, seat: string, playerName: string, ctx: EngineContext): void;
  /** DM gỡ hẳn người chơi khỏi vai (để người khác nhận). Ném GameError nếu không cho phép. */
  remove?(state: S, seat: string, ctx: EngineContext): void;
  view(state: S, viewer: Viewer, ctx: EngineContext): unknown;
  act(state: S, viewer: Viewer, name: string, args: any, ctx: EngineContext): ActResult | void;
  /** Giới hạn tần suất theo thiết bị người chơi cho từng thao tác (DM không bị giới hạn). Quá mức → 429 RATE_LIMITED. */
  limits?: Record<string, { max: number; windowMs: number }>;
  /** Thao tác không cần đăng nhập (vd. bạn bè trợ lực). */
  publicAct?(state: S, name: string, args: any, ctx: EngineContext): ActResult | void;
  status(state: S): RoomStatus;
  /** DM kết thúc phòng từ trang quản lý. */
  end(state: S): void;
}

/** Lỗi luật chơi: thông báo hiển thị nguyên văn cho người dùng. */
export class GameError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 409, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const fail = (message: string, status = 409, code?: string): never => {
  throw new GameError(message, status, code);
};
