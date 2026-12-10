/**
 * Quy tắc nền tảng cho phòng chơi, độc lập với nơi lưu (Store) và với kịch bản (engine).
 *
 * - DM: tài khoản Supabase có hàng `profiles` đang active; chỉ điều khiển phòng của mình (admin: mọi phòng).
 * - Người chơi: mã phòng + chọn vai + tên → nhận token thiết bị (lưu ở trình duyệt, server chỉ giữ sha256).
 *   Văng ra: mở lại là vào tiếp bằng token. Đổi máy: chọn lại đúng vai; được cấp token mới nếu máy cũ
 *   đã offline, còn nếu máy cũ vẫn online thì cần DM "Giải phóng".
 */
import { createHash, randomBytes, randomInt } from "node:crypto";
import { getEngine } from "../scenarios/registry";
import { GameError, fail, type EngineContext, type RoomStatus, type ScenarioEngine, type SeatState, type Viewer } from "../scenarios/types";
import { DuplicateError, type Profile, type RoomRow, type SeatOp, type SeatRow, type Store } from "./store";

export const ONLINE_MS = 45_000;
const MAX_RETRIES = 20;
/** Chỉ ghi last_seen khi giá trị cũ đã cũ hơn mức này (ngưỡng online là ONLINE_MS, nhịp tim client 20 giây). */
const TOUCH_MS = 10_000;
const backoff = (attempt: number) => new Promise((r) => setTimeout(r, Math.random() * Math.min(400, 25 * 2 ** attempt)));

export interface Caller {
  dm?: Profile | null;
  token?: string | null;
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const newToken = () => randomBytes(24).toString("base64url");
const ms = (iso: string | null) => (iso ? Date.parse(iso) : null);

export function seatStates(rows: SeatRow[], now = Date.now()): SeatState[] {
  return rows.map((r) => {
    const lastSeen = ms(r.last_seen);
    const claimed = !!r.token_hash;
    return { seat: r.seat, playerName: r.player_name, claimed, online: claimed && lastSeen !== null && now - lastSeen < ONLINE_MS, lastSeen, joinedAt: ms(r.joined_at) ?? now };
  });
}

function context(room: RoomRow, seats: SeatRow[]): EngineContext {
  return { code: room.code, roomId: room.id, title: room.title, createdAt: Date.parse(room.created_at), seats: seatStates(seats) };
}

function engineOf(room: { scenario_id: string }): ScenarioEngine {
  const engine = getEngine(room.scenario_id);
  if (!engine) fail("Kịch bản của phòng này chưa được cài đặt.", 500);
  return engine!;
}

const validCode = (code: string) => /^\d{8}$/.test(code);

export function createRoomService(store: Store) {
  /** mã phòng → kịch bản (không đổi suốt đời phòng); để áp giới hạn tần suất mà không tốn thêm truy vấn. */
  const scenarioOf = new Map<string, string>();

  /** Phòng + ghế trong một lượt truy vấn. */
  async function load(code: string) {
    if (!validCode(code)) fail("Mã phòng cần gồm 8 chữ số.", 400);
    const got = await store.getRoomWithSeats(code);
    if (!got) fail("Không tìm thấy phòng. Kiểm tra lại mã phòng.", 404, "ROOM_NOT_FOUND");
    if (scenarioOf.size > 5000) scenarioOf.clear();
    scenarioOf.set(code, got!.room.scenario_id);
    return got!;
  }

  /** Áp thao tác ghế lên bản sao trong bộ nhớ, giống hệt những gì commit_room vừa ghi (khỏi đọc lại DB). */
  function applySeatOp(seats: SeatRow[], op: SeatOp | null | undefined, roomId: string): SeatRow[] {
    if (!op) return seats;
    const now = new Date().toISOString();
    if (op.op === "remove") return seats.filter((s) => s.seat !== op.seat);
    const at = seats.findIndex((s) => s.seat === op.seat);
    if (op.op === "release") return seats.map((s, i) => (i === at ? { ...s, token_hash: null, last_seen: null } : s));
    const row: SeatRow = { room_id: roomId, seat: op.seat, player_name: op.name, token_hash: op.token_hash, joined_at: at >= 0 ? seats[at].joined_at : now, last_seen: now };
    return at >= 0 ? seats.map((s, i) => (i === at ? row : s)) : [...seats, row];
  }

  function assertDm(dm: Profile | null | undefined): Profile {
    if (!dm || !dm.active) fail("Bạn cần đăng nhập bằng tài khoản DM.", 401, "DM_REQUIRED");
    return dm!;
  }

  function assertOwner(room: RoomRow, dm: Profile | null | undefined) {
    const p = assertDm(dm);
    if (p.role !== "admin" && room.dm_id !== p.id) fail("Phòng này thuộc về DM khác.", 403);
    return p;
  }

  /**
   * Chạy `work` trên state mới nhất rồi ghi lại; nếu có người ghi trước thì đọc lại và chạy lại.
   * `work` trả về thao tác ghế (nếu có) và dữ liệu trả cho người gọi.
   */
  async function mutate<T>(code: string, work: (room: RoomRow, seats: SeatRow[], engine: ScenarioEngine) => { seat?: SeatOp | null; value: T; skip?: boolean }) {
    return serial(code, () => mutateNow(code, work));
  }

  /**
   * Xếp hàng các lần ghi của CÙNG một phòng trong instance này: không thử lại vô ích khi nhiều người bấm cùng lúc.
   * Giữa các instance (Vercel) vẫn dựa vào khóa lạc quan + thử lại bên dưới.
   */
  const queues = new Map<string, Promise<void>>();
  function serial<R>(code: string, fn: () => Promise<R>): Promise<R> {
    const run = (queues.get(code) ?? Promise.resolve()).then(fn); // hàng đợi không bao giờ reject
    const tail = run.then(() => {}, () => {});
    queues.set(code, tail);
    void tail.then(() => { if (queues.get(code) === tail) queues.delete(code); });
    return run;
  }

  async function mutateNow<T>(code: string, work: (room: RoomRow, seats: SeatRow[], engine: ScenarioEngine) => { seat?: SeatOp | null; value: T; skip?: boolean }) {
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      const { room, seats } = await load(code);
      const engine = engineOf(room);
      const out = work(room, seats, engine);
      if (out.skip) return { room, seats, value: out.value, version: room.version };
      const status: RoomStatus = engine.status(room.state);
      const version = await store.commit(room.id, room.version, room.state, status === room.status ? null : status, out.seat ?? null);
      if (version !== null) {
        room.version = version;
        room.status = status;
        return { room, seats: applySeatOp(seats, out.seat, room.id), value: out.value, version };
      }
      await backoff(attempt); // có người ghi trước: đợi ngẫu nhiên rồi đọc lại
    }
    fail("Phòng đang có nhiều thao tác cùng lúc. Vui lòng thử lại.", 409, "BUSY");
    throw new Error("unreachable");
  }

  /**
   * Giới hạn tần suất trong bộ nhớ, theo (phòng, thao tác, thiết bị). Chạy TRƯỚC hàng đợi ghi nên spam không làm nghẽn phòng.
   * Mỗi instance đếm riêng (Vercel nhiều instance → giới hạn thực tế lỏng hơn, đủ để chặn dò đáp án tự động).
   */
  const hits = new Map<string, number[]>();
  function throttle(code: string, name: string, token: string, rule: { max: number; windowMs: number }) {
    const now = Date.now();
    if (hits.size > 5000) for (const [k, v] of hits) if (now - v[v.length - 1] > 120_000) hits.delete(k);
    const key = `${code}:${name}:${hashToken(token)}`;
    const recent = (hits.get(key) ?? []).filter((t) => now - t < rule.windowMs);
    if (recent.length >= rule.max) {
      hits.set(key, recent);
      const wait = Math.max(1, Math.ceil((rule.windowMs - (now - recent[0])) / 1000));
      fail(`Bạn thử quá nhanh. Hãy đợi khoảng ${wait} giây rồi thử lại.`, 429, "RATE_LIMITED");
    }
    recent.push(now);
    hits.set(key, recent);
  }

  function buildView(room: RoomRow, seats: SeatRow[], viewer: Viewer) {
    const engine = engineOf(room);
    return {
      roomId: room.id,
      code: room.code,
      scenarioId: room.scenario_id,
      title: room.title,
      status: room.status,
      version: room.version,
      viewer,
      view: engine.view(room.state, viewer, context(room, seats)),
    };
  }

  return {
    async createRoom(dm: Profile | null | undefined, scenarioId: string, title?: string | null) {
      const p = assertDm(dm);
      const scenario = await store.scenario(scenarioId);
      const engine = getEngine(scenarioId);
      if (!scenario || !scenario.active || !engine) fail("Kịch bản không tồn tại hoặc đang tạm ẩn.", 404);
      const cleanTitle = String(title ?? "").trim().slice(0, 80) || null;
      for (let i = 0; i < 20; i++) {
        const code = String(randomInt(10_000_000, 100_000_000));
        const state = engine!.createState({ code, title: cleanTitle });
        try {
          const room = await store.insertRoom({ code, scenario_id: scenarioId, dm_id: p.id, title: cleanTitle, status: engine!.status(state), state });
          return { code: room.code, roomId: room.id };
        } catch (e) {
          if (e instanceof DuplicateError) continue;
          throw e;
        }
      }
      return fail("Không tạo được mã phòng, hãy thử lại.", 503);
    },

    /** Thông tin công khai cho màn chọn vai. */
    async publicInfo(code: string) {
      const { room, seats } = await load(code);
      const scenario = await store.scenario(room.scenario_id);
      const engine = engineOf(room);
      const states = seatStates(seats);
      return {
        code: room.code,
        title: room.title,
        status: room.status,
        scenario: scenario ? { id: scenario.id, title: scenario.title, poster: scenario.poster_url, tagline: scenario.tagline } : { id: room.scenario_id, title: room.scenario_id, poster: null, tagline: null },
        seats: engine.seats.map((def) => {
          const s = states.find((x) => x.seat === def.id);
          return { ...def, taken: !!s, claimed: !!s?.claimed, online: !!s?.online, playerName: s?.playerName ?? null };
        }),
      };
    },

    async join(code: string, seatId: string, rawName: string, token?: string | null) {
      const name = String(rawName || "").normalize("NFKC").trim().replace(/\s+/g, " ");
      if (!name || name.length > 40) fail("Nhập tên từ 1 đến 40 ký tự.", 400);
      let issued = "";
      const out = await mutate(code, (room, seats, engine) => {
        if (!engine.seats.some((s) => s.id === seatId)) fail("Nhân vật không tồn tại.", 400);
        const states = seatStates(seats);
        const row = seats.find((s) => s.seat === seatId);
        const mine = token ? seats.find((s) => s.token_hash === hashToken(token)) : undefined;
        if (mine && mine.seat !== seatId) fail("Máy này đang giữ một vai khác trong phòng. Hãy rời vai đó trước.");
        if (row) {
          // Vào lại vai đã có người nhận.
          if (mine && mine.seat === seatId) { issued = token!; return { value: null, skip: true }; }
          if (states.find((s) => s.seat === seatId)?.online) fail("Vai này đang được dùng trên một thiết bị khác. Nếu đó là máy cũ của bạn, hãy nhờ DM bấm “Giải phóng”.", 409, "SEAT_BUSY");
          issued = newToken();
          return { seat: { op: "claim", seat: seatId, name, token_hash: hashToken(issued) }, value: null };
        }
        if (room.status === "ended") fail("Phòng đã kết thúc, không nhận thêm người chơi mới.");
        engine.join(room.state, seatId, name, context(room, seats));
        issued = newToken();
        return { seat: { op: "claim", seat: seatId, name, token_hash: hashToken(issued) }, value: null };
      });
      if (issued === token) await store.touchSeat(out.room.id, seatId); // vào lại cùng máy: chỉ ghi nhận online
      return { token: issued, seat: seatId, code, scenarioId: out.room.scenario_id };
    },

    /** Lấy view; since = version client đang có → trả unchanged nếu chưa đổi. Đồng thời là nhịp tim online. */
    async view(code: string, caller: Caller, since?: number | null) {
      const { room, seats } = await load(code);
      const viewer = identify(room, seats, caller);
      if (viewer.kind === "player") {
        const seen = ms(seats.find((s) => s.seat === viewer.seat)?.last_seen ?? null);
        if (seen === null || Date.now() - seen >= TOUCH_MS) await store.touchSeat(room.id, viewer.seat);
      }
      if (since != null && since === room.version) return { unchanged: true as const, version: room.version, roomId: room.id, serverNow: Date.now() };
      return buildView(room, seats, viewer);
    },

    async act(code: string, caller: Caller, name: string, args: any) {
      if (typeof name !== "string" || !name || name.length > 60) fail("Thao tác không hợp lệ.", 400);
      if (caller.token) {
        // Lần đầu một phòng xuất hiện ở instance này chưa biết kịch bản → chưa giới hạn; từ lần sau (sau load) thì có.
        const sid = scenarioOf.get(code);
        const rule = sid ? getEngine(sid)?.limits?.[name] : undefined;
        if (rule) throttle(code, name, caller.token, rule);
      }
      let viewer: Viewer = { kind: "dm" };
      const out = await mutate(code, (room, seats, engine) => {
        viewer = identify(room, seats, caller);
        if (name.startsWith("room.")) {
          if (viewer.kind !== "dm") fail("Chỉ DM được thực hiện thao tác này.", 403);
          const seat = String(args?.seat ?? "");
          switch (name) {
            case "room.release":
              if (!seats.some((s) => s.seat === seat)) fail("Vai này chưa có người nhận.");
              return { seat: { op: "release", seat }, value: null };
            case "room.remove":
              if (!seats.some((s) => s.seat === seat)) fail("Vai này chưa có người nhận.");
              if (!engine.remove) fail("Kịch bản này không cho gỡ người chơi; hãy dùng Giải phóng.");
              engine.remove!(room.state, seat, context(room, seats));
              return { seat: { op: "remove", seat }, value: null };
            case "room.end":
              engine.end(room.state);
              return { value: null };
            default:
              return fail("Thao tác không hợp lệ.", 400);
          }
        }
        const res = engine.act(room.state, viewer, name, args ?? {}, context(room, seats)) || {};
        return { value: res.result, skip: res.changed === false };
      });
      return { ...buildView(out.room, out.seats, viewer), result: out.value };
    },

    async publicAct(code: string, name: string, args: any) {
      const out = await mutate(code, (room, seats, engine) => {
        if (!engine.publicAct) fail("Thao tác không hợp lệ.", 400);
        const res = engine.publicAct!(room.state, name, args ?? {}, context(room, seats)) || {};
        return { value: res.result, skip: res.changed === false };
      });
      return { result: out.value };
    },

    /** Dữ liệu cho trang quản lý phòng của DM. */
    async hub(code: string, dm: Profile | null | undefined) {
      const { room, seats } = await load(code);
      assertOwner(room, dm);
      const scenario = await store.scenario(room.scenario_id);
      const engine = engineOf(room);
      const states = seatStates(seats);
      return {
        roomId: room.id, code: room.code, title: room.title, status: room.status, version: room.version,
        createdAt: room.created_at, endedAt: room.ended_at, removable: !!engine.remove,
        scenario: scenario ? { id: scenario.id, title: scenario.title, poster: scenario.poster_url, players: scenario.players } : { id: room.scenario_id, title: room.scenario_id, poster: null, players: engine.seats.length },
        seats: engine.seats.map((def) => {
          const s = states.find((x) => x.seat === def.id);
          return { ...def, taken: !!s, claimed: !!s?.claimed, online: !!s?.online, playerName: s?.playerName ?? null, lastSeen: s?.lastSeen ?? null };
        }),
      };
    },

    async listRooms(dm: Profile | null | undefined) {
      const p = assertDm(dm);
      return store.listRooms(p.role === "admin" ? null : p.id);
    },

    async deleteRoom(code: string, dm: Profile | null | undefined) {
      const { room } = await load(code);
      assertOwner(room, dm);
      await store.deleteRoom(room.id);
      return { ok: true };
    },
  };

  function identify(room: RoomRow, seats: SeatRow[], caller: Caller): Viewer {
    if (caller.token) {
      const row = seats.find((s) => s.token_hash === hashToken(caller.token!));
      if (!row) fail("Thiết bị này không còn giữ vai trong phòng. Hãy chọn lại nhân vật.", 401, "SEAT_LOST");
      return { kind: "player", seat: row!.seat };
    }
    assertOwner(room, caller.dm);
    return { kind: "dm" };
  }
}

export type RoomService = ReturnType<typeof createRoomService>;
export { GameError };
