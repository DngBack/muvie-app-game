/**
 * Mười Năm Tựa Một Bó Hoa — luật chơi (chuyển từ muvie-bouquet/lib/engine.mjs).
 * Khác bản cũ: không còn token trong state; nền tảng truyền vào `viewer` đã xác thực.
 */
import { fail, type ScenarioEngine, type Viewer } from "../types";
import * as data from "./game-data.mjs";
import { story as storyData } from "./story.mjs";

const roles = data.roles as any[];
const catalog = data.catalog as any[][];
const writingStages = data.writingStages as Record<number, number>;
const displayName = data.displayName as (role: any, stage?: number) => string;
const story = storyData as any[];

type Who = "dm" | string;
const whoOf = (v: Viewer): Who => (v.kind === "dm" ? "dm" : v.seat);

export function createState(code: string) {
  return {
    code, created: Date.now(), closed: false, stage: 0, pairingVersion: 2,
    players: {} as Record<string, { name: string; joined: number }>,
    posts: [] as any[], likes: {} as Record<string, string[]>,
    /** Bình luận theo id bài viết. KHÔNG nằm trong view (xem `comments` ở dưới): chỉ tải khi mở trang, không tự cập nhật cho người khác. */
    comments: {} as Record<string, { id: string; role: string; text: string; at: number }[]>,
    balances: [100000, 100000, 100000], round: 0,
    answers: {} as Record<number, Record<string, number[]>>,
    settlements: [] as any[], shopping: {} as Record<string, any>, shopStart: null as number | null,
    log: [] as { at: number; text: string }[], version: 0,
  };
}
export type BouquetState = ReturnType<typeof createState>;

function log(r: BouquetState, text: string) { r.log.unshift({ at: Date.now(), text }); r.log = r.log.slice(0, 150); }

export function rank(balances: number[]) {
  return balances.map((balance, pair) => ({ pair, balance })).sort((a, b) => {
    const av = a.balance > 0, bv = b.balance > 0;
    if (av !== bv) return av ? -1 : 1;
    return av ? a.balance - b.balance : b.balance - a.balance;
  });
}

/**
 * Bảng tin gồm HAI phần tách bạch, xếp theo quy tắc cố định (không phụ thuộc ai gửi trước; mọi người thấy cùng một thứ tự):
 *  1. "news"  — bản tin của game và ảnh chung của chương trình, theo mốc: mốc mới nhất ở trên; trong mốc, số lớn trước.
 *               Bản tin thuộc mốc mở nó (`unlock`); ảnh chung thuộc mốc 4.
 *  2. "reflection" — cảm nghĩ của người chơi, ở DƯỚI CÙNG: theo lượt viết (lượt 3 → 2 → 1), trong lượt xếp theo cặp đôi (seatOrder).
 * Mỗi bài trả kèm `section` và `group` (mốc cho news, số lượt cho reflection) để giao diện chia nhóm có tiêu đề.
 */
// Thứ tự nhân vật khi hiển thị: theo từng cặp đôi, đúng như danh sách `pairs` (Lâm Vũ & Lý Trạch Viễn, Diệp Tiêu Tiêu & Tống Bạc Giản, ...),
// tra bằng TÊN THẬT vì từ mốc 2 giao diện hiện tên thật (mã ghế là danh tính giả nên xếp theo mã ghế sẽ trông rời rạc).
const castNames = (data.pairs as string[]).flatMap((p) => p.split(" & "));
const seatOrder: Record<string, number> = Object.fromEntries(roles.map((r) => { const i = castNames.indexOf(r.trueName || r.name); return [r.id, i < 0 ? 99 : i]; }));
export function feed(room: BouquetState): any[] {
  const news = [...story.filter((p) => p.unlock <= room.stage), ...room.posts.filter((p) => !p.slot)]
    .map((p) => ({ ...p, section: "news", group: p.unlock ?? 4 }))
    .sort((a, b) => b.group - a.group || (b.number ?? 0) - (a.number ?? 0));
  const reflections = room.posts.filter((p) => p.slot)
    .map((p) => ({ ...p, section: "reflection", group: p.slot }))
    .sort((a, b) => b.group - a.group || (seatOrder[a.role] ?? 99) - (seatOrder[b.role] ?? 99) || a.at - b.at);
  return [...news, ...reflections];
}

const COMMENT_MAX = 300, COMMENTS_PER_POST = 200;
const postExists = (r: BouquetState, id: unknown) => story.filter((p) => p.unlock <= r.stage).concat(r.posts).some((p) => p.id === id);
const commentAuthor = (role: string, stage: number) => (role === "dm" ? "Ê-kíp Muvie" : displayName(roles.find((x) => x.id === role), stage));
/** Toàn bộ bình luận, kèm tên hiển thị hiện tại (đổi sang tên thật từ mốc 2 như các bài viết). */
export function commentsOf(r: BouquetState) {
  return Object.fromEntries(Object.entries(r.comments || {}).map(([postId, list]) => [postId, list.map((c) => ({ id: c.id, role: c.role, author: commentAuthor(c.role, r.stage), text: c.text }))]));
}

export function view(room: BouquetState, who: Who) {
  const r: any = { ...room };
  delete r.likes;
  delete r.comments; // bình luận lấy riêng bằng thao tác `comments`, để bình luận mới không làm bảng tin tự đổi
  r.players = Object.fromEntries(Object.entries(room.players).map(([id, p]) => [id, { name: p.name, joined: p.joined }]));
  r.posts = feed(room).map((p) => ({
    ...p,
    author: p.role ? displayName(roles.find((x) => x.id === p.role), room.stage) : p.author,
    likes: (room.likes[p.id] || []).length,
    liked: (room.likes[p.id] || []).includes(who),
  }));
  r.who = who; r.serverNow = Date.now();
  if (who !== "dm") {
    r.answers = Object.fromEntries(Object.entries(room.answers).map(([round, ans]) => [round, { submitted: !!ans[who], mine: ans[who] || null, count: Object.keys(ans).length }]));
    r.shopping = { mine: room.shopping[who] || null, count: Object.keys(room.shopping).length };
    r.log = [];
  }
  return r;
}

export function settlement(r: BouquetState) {
  if (r.stage !== 3) fail("Chưa mở Hành trình chân ái.");
  if (r.settlements.some((s) => s.round === r.round)) fail("Vòng này đã tính chi phí.");
  const ans = r.answers[r.round] || {};
  if (Object.keys(ans).length !== 6) fail("Cần đủ 6/6 người nộp lựa chọn.");
  const details = [];
  for (let pair = 0; pair < 3; pair++) {
    const ids = roles.filter((p) => p.pair === pair).map((p) => p.id), a = ans[ids[0]], b = ans[ids[1]];
    const common = a.filter((x) => b.includes(x)), charged = [...a.filter((x) => !b.includes(x)), ...b.filter((x) => !a.includes(x))];
    const cost = charged.reduce((s, i) => s + catalog[r.round][i][1], 0);
    r.balances[pair] -= cost;
    details.push({ pair, common, charged, cost, balance: r.balances[pair], choices: [a, b] });
  }
  r.settlements.push({ round: r.round, details });
  log(r, "Tính chi phí vòng " + (r.round + 1));
}

export function mutate(r: BouquetState, who: Who, action: string, data: any = {}) {
  if (r.closed) fail("Phòng đã kết thúc. Bạn vẫn có thể xem kỷ niệm.");
  const dm = () => { if (who !== "dm") fail("Chỉ DM được thực hiện thao tác này.", 403); };
  const player = () => { if (who === "dm") fail("Thao tác dành cho người chơi."); };
  switch (action) {
    case "stage": {
      dm();
      const next = Number(data.stage);
      if (!Number.isInteger(next) || next < 0 || next > 8) fail("Mốc không hợp lệ.");
      if (next < r.stage) fail("Nội dung đã mở không thể khóa lại. Hãy tạo phòng mới để chạy lại.");
      if (next > r.stage + 1) fail("Hãy mở lần lượt theo kịch bản.");
      if (next > r.stage && Object.keys(r.players).length !== 6) fail("Cần đủ sáu người nhận vai trước khi mở mốc.");
      if (r.stage === 3 && next === 4 && r.settlements.length !== 5) fail("Cần hoàn thành đủ năm vòng trước khi kết thúc hành trình.");
      r.stage = next; log(r, "Mở mốc " + next); break;
    }
    case "post": {
      player();
      const slot = writingStages[r.stage];
      if (!slot) fail("DM chưa mở lượt viết cảm nghĩ.");
      if (r.posts.some((p) => p.role === who && p.slot === slot)) fail("Bạn đã gửi bài trong lượt này.");
      const text = String(data.text || "").trim();
      if (!text || text.length > 1200) fail("Bài viết cần từ 1 đến 1.200 ký tự.");
      r.posts.push({ id: crypto.randomUUID(), author: displayName(roles.find((p) => p.id === who), r.stage), role: who, text, slot, at: Date.now() });
      break;
    }
    case "official": {
      dm();
      if (r.stage < 4) fail("Ảnh chương trình mở sau lễ cưới thử.");
      const image = String(data.image || "");
      if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 600000) fail("Ảnh cần là JPEG, PNG hoặc WebP dưới 450 KB.");
      r.posts = r.posts.filter((p) => p.id !== "official");
      r.posts.push({ id: "official", author: "Ê-kíp Muvie", text: "Một lễ cưới, ba cặp đôi, và một tấm hình để nhớ. Cảm ơn các bạn đã cùng ghi hình.", image, at: Date.now() });
      break;
    }
    case "like": {
      if (!story.filter((p) => p.unlock <= r.stage).concat(r.posts).some((p) => p.id === data.id)) fail("Không tìm thấy bài viết.");
      const a = r.likes[data.id] || [];
      r.likes[data.id] = a.includes(who) ? a.filter((x) => x !== who) : [...a, who];
      break;
    }
    case "comment": {
      if (!postExists(r, data.id)) fail("Không tìm thấy bài viết.");
      const text = String(data.text || "").trim();
      if (!text || text.length > COMMENT_MAX) fail(`Bình luận cần từ 1 đến ${COMMENT_MAX} ký tự.`);
      const list = ((r.comments ||= {})[data.id] ||= []);
      if (list.length >= COMMENTS_PER_POST) fail("Bài viết này đã đủ bình luận.");
      list.push({ id: crypto.randomUUID(), role: who, text, at: Date.now() });
      break;
    }
    case "comment-delete": {
      const list = r.comments?.[data.id] || [];
      const c = list.find((x) => x.id === data.commentId);
      if (!c) fail("Không tìm thấy bình luận.");
      if (who !== "dm" && c!.role !== who) fail("Bạn chỉ xóa được bình luận của mình.", 403);
      r.comments[data.id] = list.filter((x) => x.id !== data.commentId);
      break;
    }
    case "choose": {
      player();
      if (r.stage !== 3) fail("Chưa mở hành trình.");
      if (Number(data.round) !== r.round) fail("Vòng chơi đã thay đổi.");
      if (r.settlements.some((s) => s.round === r.round)) fail("Vòng đã chốt chi phí.");
      if (r.answers[r.round]?.[who]) fail("Đã nộp lựa chọn.");
      const choices = [...new Set<number>(data.choices || [])];
      if (!choices.every((i) => Number.isInteger(i) && catalog[r.round][i])) fail("Lựa chọn không hợp lệ.");
      if (r.round < 3 && choices.length !== 1) fail("Hãy chọn đúng một phương án.");
      if (r.round === 3 && (choices.length < 1 || choices.length > 9)) fail("Chọn từ một đến chín hoạt động.");
      if (r.round === 4) fail("Hãy dùng thao tác mua nhanh.");
      r.answers[r.round] ||= {};
      r.answers[r.round][who] = choices;
      break;
    }
    case "shop-start":
      dm();
      if (r.stage !== 3 || r.round !== 4) fail("Chưa đến vòng mua sắm.");
      if (r.shopStart) fail("Đếm ngược đã bắt đầu.");
      r.shopStart = Date.now(); log(r, "Bắt đầu mua nhanh"); break;
    case "shop-open": {
      player();
      if (r.stage !== 3 || r.round !== 4 || !r.shopStart) fail("DM chưa bắt đầu mua nhanh.");
      if (!r.shopping[who]) r.shopping[who] = { started: Date.now(), choices: [], done: false };
      break;
    }
    case "buy": {
      player();
      const s = r.shopping[who];
      if (r.stage !== 3 || r.round !== 4 || !s || s.done || Date.now() > s.started + 10000) fail("Thời gian mua nhanh đã kết thúc.");
      const item = Number(data.item);
      if (!Number.isInteger(item) || !catalog[4][item]) fail("Món hàng không hợp lệ.");
      if (s.choices.includes(item)) fail("Bạn đã chọn món hàng này.");
      s.choices.push(item); break;
    }
    case "shop-done": {
      player();
      const s = r.shopping[who];
      if (!s || r.round !== 4) fail("Chưa bắt đầu mua nhanh.");
      if (data.choices !== undefined) {
        const choices = [...new Set<number>(data.choices || [])];
        if (Date.now() > s.started + 12000) fail("Thời gian mua nhanh đã kết thúc.");
        if (!choices.every((i) => Number.isInteger(i) && catalog[4][i])) fail("Lựa chọn mua sắm không hợp lệ.");
        s.choices = choices;
      }
      s.done = true; r.answers[4] ||= {}; r.answers[4][who] = [...s.choices]; break;
    }
    case "settle": dm(); settlement(r); break;
    case "round": {
      dm();
      if (r.stage !== 3 || r.round >= 4) fail("Không thể chuyển vòng.");
      if (!r.settlements.some((s) => s.round === r.round)) fail("Phải tính chi phí trước khi chuyển vòng.");
      r.round++; log(r, "Mở vòng " + (r.round + 1)); break;
    }
    case "adjust": {
      dm();
      const pair = Number(data.pair), amount = Number(data.amount), reason = String(data.reason || "").trim();
      if (!Number.isInteger(pair) || pair < 0 || pair > 2 || !Number.isInteger(amount) || Math.abs(amount) > 1000000 || !reason) fail("Nhập số tiền nguyên và lý do điều chỉnh.");
      r.balances[pair] += amount; log(r, `Điều chỉnh cặp ${pair + 1}: ${amount}. ${reason}`); break;
    }
    case "close": dm(); r.closed = true; log(r, "Kết thúc phòng"); break;
    default: fail("Thao tác không hợp lệ.");
  }
  r.version++;
  return r;
}

export function join(r: BouquetState, role: string, name: string) {
  if (!roles.some((p) => p.id === role)) fail("Hãy chọn nhân vật.");
  if (r.closed) fail("Phòng đã kết thúc.");
  r.players[role] = { name, joined: Date.now() };
  r.version++;
}

export const bouquet: ScenarioEngine<BouquetState> = {
  id: "bouquet",
  seats: roles.map((r) => ({ id: r.id, name: r.name, subtitle: r.tag, avatar: r.portrait, color: r.color })),
  createState: ({ code }) => createState(code),
  join: (state, seat, name) => join(state, seat, name),
  remove(state, seat) {
    if (state.stage !== 0) fail("Chỉ gỡ người chơi trước khi khai máy để bảo toàn lựa chọn.");
    delete state.players[seat];
    state.version++;
  },
  view: (state, viewer) => view(state, whoOf(viewer)),
  act(state, viewer, name, args) {
    // Đọc bình luận: chỉ đọc, không ghi phòng (không tăng version → không phát tín hiệu Realtime cho ai).
    if (name === "comments") return { result: { comments: commentsOf(state) }, changed: false };
    mutate(state, whoOf(viewer), name, args);
    if (name === "comment") {
      const mine = state.comments[args.id].at(-1)!;
      return { result: { comment: { id: mine.id, role: mine.role, author: commentAuthor(mine.role, state.stage), text: mine.text } } };
    }
  },
  /** Giới hạn tần suất bình luận theo thiết bị (chống spam). */
  limits: { comment: { max: 12, windowMs: 60_000 } },
  status: (s) => (s.closed ? "ended" : s.stage > 0 ? "playing" : "lobby"),
  end(s) { if (!s.closed) { s.closed = true; log(s, "Kết thúc phòng"); s.version++; } },
};
