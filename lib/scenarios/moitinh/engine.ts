/**
 * Mối Tình Đẫm Máu — Thiên Hy Niên 2.0.
 * Bản cũ ghi thẳng vào Supabase từ trình duyệt (bảng rooms/room_players + hàm SQL theo khóa).
 * Ở đây cùng dữ liệu được giữ trong state của phòng và đi qua API nền tảng.
 */
import { fail, type ScenarioEngine, type Viewer } from "../types";
import { CHARACTERS } from "../../../app/_games/moitinh/content/characters";
import { containsKeyword, sameName } from "./normalize";
import { GATE_KEYWORDS, NAME_L1, NAME_L2, SECURITY_KEYWORDS } from "./answers";

const STAGE_KEYS = ["chat", "i1", "i2", "i3", "i4", "i5", "i6", "final"] as const;
type StageKey = (typeof STAGE_KEYS)[number];
type Stage = Record<StageKey, boolean>;
const DEFAULT_STAGE: Stage = { chat: false, i1: false, i2: false, i3: false, i4: false, i5: false, i6: false, final: false };

export interface MoitinhState {
  code: string;
  name: string | null;
  stage: Stage;
  ending: "off" | "continue" | null;
  script_step: number;
  created_at: string;
  closed_at: string | null;
  /** Tiến độ từng ghế ("1".."6"): khóa phẳng, merge nông. */
  progress: Record<string, Record<string, unknown>>;
}

const SEAT_IDS = CHARACTERS.map((c) => String(c.slot));
const MAX_PROGRESS_KEYS = 200;

function cleanPatch(patch: unknown): Record<string, unknown> {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) fail("Dữ liệu tiến độ không hợp lệ.");
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (!/^[a-z0-9_]{1,40}$/i.test(k)) continue;
    if (v === null || ["boolean", "number"].includes(typeof v) || (typeof v === "string" && v.length <= 500)) out[k] = v;
  }
  return out;
}

function checkAnswer(args: any) {
  const answer = String(args?.answer ?? "").slice(0, 200);
  if (!answer.trim()) return { ok: false };
  const slot = Number(args?.slot);
  switch (args?.kind) {
    case "l1": return { ok: (NAME_L1[slot] ?? []).some((n) => sameName(n, answer)) };
    case "l2": {
      const ok = (NAME_L2[slot] ?? []).some((n) => sameName(n, answer));
      const used = !ok && (NAME_L1[slot] ?? []).some((n) => sameName(n, answer));
      return { ok, used };
    }
    case "sec": return { ok: containsKeyword(answer, SECURITY_KEYWORDS[slot]?.[Number(args?.q) - 1] ?? []) };
    case "head":
    case "weapon": return { ok: containsKeyword(answer, GATE_KEYWORDS[args.kind as "head" | "weapon"]) };
    default: return fail("Loại câu hỏi không hợp lệ.", 400);
  }
}

/**
 * Cổng đáp án: cờ tiến độ chỉ do SERVER ghi khi `check` đúng (người chơi không tự đặt được qua save_progress).
 * `stage`: giai đoạn phải đang mở mới được chấm; `slot`: có buộc là nhân vật của chính người gọi không.
 */
function gateOf(args: any): { stage: StageKey; key: string | null; ownSlot: boolean } {
  switch (args?.kind) {
    case "l1": return { stage: "chat", key: "name_ok", ownSlot: true };
    case "l2": return { stage: "i2", key: "l2_ok", ownSlot: true };
    case "sec": {
      const q = Number(args?.q);
      return { stage: "i2", key: Number.isInteger(q) && q >= 1 && q <= 4 ? `sec_${q}` : null, ownSlot: true };
    }
    case "head": return { stage: "i4", key: "head_ok", ownSlot: false };
    case "weapon": return { stage: "i5", key: "weapon_ok", ownSlot: false };
    default: return fail("Loại câu hỏi không hợp lệ.", 400);
  }
}

/** Khóa tiến độ người chơi không được tự ghi: nhận từ `check` đúng, hoặc do DM đặt (set_progress). */
const SERVER_KEYS = new Set(["name_ok", "l2_ok", "sec_1", "sec_2", "sec_3", "sec_4", "head_ok", "weapon_ok", "reset_at"]);
/** Khóa hoàn thành của giao diện có cổng đáp án → cần cờ do server cấp trước đó. */
const DONE_REQUIRES: Record<string, string[]> = { i2_done: ["l2_ok", "sec_1", "sec_2", "sec_3", "sec_4"], i4_done: ["head_ok"], i5_done: ["weapon_ok"] };
const STAGE_KEY = /^(i[1-6]|final)_(line|read|done|attempts)$/;

/** Lọc patch của người chơi: bỏ khóa của server, khóa của giai đoạn chưa mở, và "done" khi chưa qua cổng. */
function filterPlayerPatch(state: MoitinhState, seat: string, patch: Record<string, unknown>) {
  const have = state.progress[seat] ?? {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (SERVER_KEYS.has(k)) continue;
    const m = STAGE_KEY.exec(k);
    if (m && !state.stage[m[1] as StageKey]) continue;
    if (DONE_REQUIRES[k] && !DONE_REQUIRES[k].every((r) => have[r] === true)) continue;
    out[k] = v;
  }
  return out;
}

export const moitinh: ScenarioEngine<MoitinhState> = {
  id: "moitinh",
  seats: CHARACTERS.map((c) => ({ id: String(c.slot), name: c.nick, subtitle: `Nhân vật ${c.slot} · ${c.gender}`, color: c.color })),

  /** Giới hạn tần suất theo thiết bị (áp trước hàng đợi ghi, xem rooms.ts): chặn dò đáp án hàng loạt. */
  limits: { check: { max: 15, windowMs: 60_000 } },

  createState: ({ code, title }) => ({
    code, name: title, stage: { ...DEFAULT_STAGE }, ending: null, script_step: 0,
    created_at: new Date().toISOString(), closed_at: null, progress: {},
  }),

  join(state, seat, _name, ctx) {
    if (!SEAT_IDS.includes(seat)) fail("Nhân vật không tồn tại.");
    if (state.closed_at) fail("Lượt chơi đã đóng.");
    state.progress[seat] ||= {};
    // Đủ 6 người → tự mở phòng chat (giống join_room của bản cũ).
    const joined = new Set([...ctx.seats.filter((s) => s.claimed).map((s) => s.seat), seat]);
    if (joined.size >= SEAT_IDS.length) state.stage.chat = true;
  },

  view(state, viewer, ctx) {
    const isDm = viewer.kind === "dm";
    const me = viewer.kind === "player" ? viewer.seat : null;
    const players = ctx.seats.map((s) => ({
      id: `${ctx.roomId}:${s.seat}`,
      room_id: ctx.roomId,
      slot: Number(s.seat),
      holder: s.claimed ? "claimed" : null,
      joined_at: new Date(s.joinedAt).toISOString(),
      last_seen: s.lastSeen ? new Date(s.lastSeen).toISOString() : new Date(0).toISOString(),
      // Người chơi chỉ thấy tiến độ của chính mình.
      progress: isDm || s.seat === me ? state.progress[s.seat] ?? {} : {},
      player_name: s.playerName,
    }));
    return {
      room: {
        id: ctx.roomId, invite_code: ctx.code, name: state.name, stage: state.stage, ending: state.ending,
        script_step: state.script_step, created_at: state.created_at, closed_at: state.closed_at,
      },
      players,
      me: me ? Number(me) : null,
    };
  },

  act(state, viewer: Viewer, name, args) {
    const dm = () => { if (viewer.kind !== "dm") fail("Chỉ người dẫn trò được thực hiện thao tác này.", 403); };
    switch (name) {
      case "update_room": {
        dm();
        const p = args?.patch ?? {};
        if ("stage" in p) {
          const s = p.stage ?? {};
          state.stage = Object.fromEntries(STAGE_KEYS.map((k) => [k, !!s[k]])) as Stage;
        }
        if ("ending" in p) {
          if (p.ending !== null && p.ending !== "off" && p.ending !== "continue") fail("Kết cục không hợp lệ.", 400);
          state.ending = p.ending;
        }
        if ("script_step" in p) {
          const n = Number(p.script_step);
          if (!Number.isInteger(n) || n < 0 || n > 1000) fail("Bước kịch bản không hợp lệ.", 400);
          state.script_step = n;
        }
        if ("closed_at" in p) {
          if (p.closed_at) {
            const at = new Date(p.closed_at);
            if (Number.isNaN(at.getTime())) fail("Thời điểm đóng phòng không hợp lệ.", 400);
            state.closed_at = at.toISOString();
          } else state.closed_at = null;
        }
        if ("name" in p) state.name = p.name ? String(p.name).slice(0, 80) : null;
        return;
      }
      case "set_progress": {
        dm();
        const slot = String(args?.slot);
        if (!SEAT_IDS.includes(slot)) fail("Ghế không hợp lệ.", 400);
        state.progress[slot] = cleanPatch(args?.progress ?? {});
        return;
      }
      case "save_progress": {
        if (viewer.kind !== "player") return fail("Thao tác dành cho người chơi.");
        if (state.closed_at) fail("Lượt chơi đã đóng.");
        const merged = { ...(state.progress[viewer.seat] ?? {}), ...filterPlayerPatch(state, viewer.seat, cleanPatch(args?.patch ?? {})) };
        if (Object.keys(merged).length > MAX_PROGRESS_KEYS) fail("Tiến độ quá lớn.", 413);
        state.progress[viewer.seat] = merged;
        return;
      }
      case "check": {
        const gate = gateOf(args);
        // DM tra cứu đáp án tự do, không ghi gì.
        if (viewer.kind === "dm") return { result: checkAnswer(args), changed: false };
        const seat = viewer.seat;
        if (gate.ownSlot && Number(args?.slot) !== Number(seat)) fail("Bạn chỉ được chấm đáp án của nhân vật mình.", 403);
        if (!state.stage[gate.stage]) fail("Giai đoạn này chưa được mở.");
        const result = checkAnswer(args);
        // Đúng lần đầu → server ghi cờ tiến độ (nguồn duy nhất của name_ok, l2_ok, sec_*, head_ok, weapon_ok).
        const progress = (state.progress[seat] ||= {});
        if (result.ok && gate.key && !state.closed_at && progress[gate.key] !== true) {
          progress[gate.key] = true;
          return { result, changed: true };
        }
        return { result, changed: false };
      }
      default:
        fail("Thao tác không hợp lệ.");
    }
  },

  status: (s) => (s.closed_at ? "ended" : s.stage.chat ? "playing" : "lobby"),
  end(s) { s.closed_at ||= new Date().toISOString(); },
};
