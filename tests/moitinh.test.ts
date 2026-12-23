/**
 * Mối Tình Thiên Niên Kỷ: server là nguồn duy nhất của các cờ "đã qua cổng đáp án", và `check` có giới hạn tần suất.
 * (chạy trên bộ nhớ, không cần mạng)
 */
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { createMemoryStore } from "../lib/server/memoryStore";
import { createRoomService } from "../lib/server/rooms";
import type { Profile, ScenarioRow } from "../lib/server/store";

const scenario = (id: string): ScenarioRow => ({ id, title: id, tagline: null, synopsis: null, genre: "x", players_label: null, players: 6, duration_label: null, difficulty: 1, poster_url: null, sort: 0, active: true });
const dm: Profile = { id: "dm", display_name: "DM", role: "dm", active: true };
const rejects = (p: Promise<unknown>, status: number, code?: string) =>
  assert.rejects(p, (e: any) => { assert.equal(e.status, status, e.message); if (code) assert.equal(e.code, code); return true; });

/** Phòng Mối Tình đủ 6 người; DM đã mở phòng chat (đủ 6 người không tự mở). */
async function room(opts: { openChat?: boolean } = {}) {
  const store = createMemoryStore({ scenarios: [scenario("moitinh")], profiles: [dm] });
  const svc = createRoomService(store);
  const { code, roomId } = await svc.createRoom(dm, "moitinh");
  const tok: string[] = [];
  for (let i = 1; i <= 6; i++) tok.push((await svc.join(code, String(i), `P${i}`)).token);
  const D = { dm };
  if (opts.openChat !== false) await svc.act(code, D, "update_room", { patch: { stage: { chat: true } } });
  const P = (n: number) => ({ token: tok[n - 1] });
  const progress = async (n: number): Promise<Record<string, unknown>> => ((await svc.view(code, D)) as any).view.players.find((p: any) => p.slot === n).progress;
  const version = () => store.rooms.get(roomId)!.version;
  const open = (...keys: string[]) => svc.act(code, D, "update_room", { patch: { stage: { chat: true, ...Object.fromEntries(keys.map((k) => [k, true])) } } });
  const save = (n: number, patch: Record<string, unknown>) => svc.act(code, P(n), "save_progress", { patch });
  const check = (n: number, args: any) => svc.act(code, P(n), "check", args) as Promise<any>;
  return { svc, code, D, P, progress, version, open, save, check };
}

test("save_progress: người chơi không tự đặt được cờ của server (name_ok, l2_ok, sec_*, head_ok, weapon_ok, reset_at)", async () => {
  const r = await room();
  await r.open("i1", "i2", "i4", "i5");
  await r.save(1, { name_ok: true, l2_ok: true, sec_1: true, sec_2: true, sec_3: true, sec_4: true, head_ok: true, weapon_ok: true, reset_at: 1, name_attempts: 3 });
  assert.deepEqual(await r.progress(1), { name_attempts: 3 });
});

test("done của giao diện có cổng cần cờ do server cấp: i2_done, i4_done, i5_done", async () => {
  const r = await room();
  await r.open("i1", "i2", "i4", "i5");
  await r.save(1, { i2_done: true, i4_done: true, i5_done: true });
  assert.deepEqual(await r.progress(1), {}, "chưa qua cổng thì không ghi được done");
  assert.equal((await r.check(1, { kind: "head", answer: "vườn hồng" })).result.ok, true);
  await r.save(1, { i4_done: true, i5_done: true });
  assert.deepEqual(await r.progress(1), { head_ok: true, i4_done: true }, "chỉ i4 (đã qua cổng head) được ghi");
});

test("i2_done cần l2_ok và đủ 4 câu bảo mật (đều do server ghi)", async () => {
  const r = await room();
  await r.open("i2");
  await r.check(1, { kind: "l2", slot: 1, answer: "Hồng Vũ" });
  await r.check(1, { kind: "sec", slot: 1, q: 1, answer: "Hồng Kim Khuê" });
  await r.save(1, { i2_done: true });
  assert.equal((await r.progress(1)).i2_done, undefined, "mới đủ 2/5 cờ");
  await r.check(1, { kind: "sec", slot: 1, q: 2, answer: "Singapore" });
  await r.check(1, { kind: "sec", slot: 1, q: 3, answer: "nỗi đau" });
  await r.check(1, { kind: "sec", slot: 1, q: 4, answer: "Mã Tiểu Quân" });
  await r.save(1, { i2_done: true });
  assert.equal((await r.progress(1)).i2_done, true);
});

test("khóa của giao diện chưa mở (i3_done, i3_line, final_read...) bị bỏ; mở rồi thì ghi được", async () => {
  const r = await room();
  await r.save(1, { i3_done: true, i3_line: 5, final_read: true, i1_attempts: 2, free_key: 1 });
  assert.deepEqual(await r.progress(1), { free_key: 1 });
  await r.open("i3");
  await r.save(1, { i3_line: 5, i3_done: true });
  assert.deepEqual(await r.progress(1), { free_key: 1, i3_line: 5, i3_done: true });
});

test("check đúng: server ghi cờ đúng 1 lần (lần sau không ghi nữa); sai thì không ghi", async () => {
  const r = await room();
  const v0 = r.version();
  assert.equal((await r.check(1, { kind: "l1", slot: 1, answer: "sai" })).result.ok, false);
  assert.equal(r.version(), v0, "sai: không ghi");
  assert.equal((await r.check(1, { kind: "l1", slot: 1, answer: "ma tieu quan" })).result.ok, true);
  assert.equal(r.version(), v0 + 1, "đúng lần đầu: 1 lần ghi");
  assert.equal((await r.check(1, { kind: "l1", slot: 1, answer: "Mã Tiểu Quân" })).result.ok, true);
  assert.equal(r.version(), v0 + 1, "đúng lần sau: không ghi thêm");
  assert.equal((await r.progress(1)).name_ok, true);
});

test("người chơi chỉ chấm đáp án của nhân vật mình (l1/l2/sec); sai slot → 403", async () => {
  const r = await room();
  await r.open("i2");
  for (const args of [
    { kind: "l1", slot: 2, answer: "Trương Chấn" }, { kind: "l2", slot: 2, answer: "Lưu Sấm" },
    { kind: "sec", slot: 2, q: 1, answer: "Lưu Cương" }, { kind: "l1", answer: "Mã Tiểu Quân" }, { kind: "l1", slot: "x", answer: "a" },
  ]) await rejects(r.check(1, args), 403);
  assert.deepEqual(await r.progress(2), {}, "không ghi gì cho ghế khác");
  assert.equal((await r.check(1, { kind: "l1", slot: "1", answer: "Mã Tiểu Quân" })).result.ok, true, "slot dạng chuỗi số vẫn đúng");
});

test("người chơi không chấm được khi giai đoạn tương ứng chưa mở (khỏi dò đáp án trước); DM thì tra tự do và không ghi", async () => {
  const r = await room();
  await rejects(r.check(1, { kind: "l2", slot: 1, answer: "Hồng Vũ" }), 409);
  await rejects(r.check(1, { kind: "head", answer: "hoa hồng" }), 409);
  await rejects(r.check(1, { kind: "weapon", answer: "giày trượt băng" }), 409);
  const v = r.version();
  const res: any = await r.svc.act(r.code, r.D, "check", { kind: "weapon", answer: "giày trượt băng" });
  assert.equal(res.result.ok, true);
  assert.equal(r.version(), v, "DM tra cứu không ghi");
  assert.deepEqual(await r.progress(1), {});
});

test("kind lạ vẫn 400; sec q ngoài khoảng → sai và không ghi cờ nào", async () => {
  const r = await room();
  await r.open("i2");
  await rejects(r.check(1, { kind: "nope", slot: 1, answer: "x" }), 400);
  const v = r.version();
  for (const q of [0, 5, "a", 1.5]) assert.equal((await r.check(1, { kind: "sec", slot: 1, q, answer: "Hồng Kim Khuê" })).result.ok, false);
  assert.equal(r.version(), v);
  assert.deepEqual(await r.progress(1), {});
});

test("phòng đã đóng: chấm đúng vẫn trả kết quả nhưng không ghi cờ", async () => {
  const r = await room();
  await r.svc.act(r.code, r.D, "update_room", { patch: { closed_at: new Date().toISOString() } });
  const v = r.version();
  assert.equal((await r.check(1, { kind: "l1", slot: 1, answer: "Mã Tiểu Quân" })).result.ok, true);
  assert.equal(r.version(), v);
  assert.deepEqual(await r.progress(1), {});
});

test("DM vẫn đặt được mọi cờ bằng set_progress (nút 'mở khóa' cho người chơi kẹt)", async () => {
  const r = await room();
  await r.svc.act(r.code, r.D, "set_progress", { slot: 1, progress: { name_ok: true, l2_ok: true, i2_done: true } });
  assert.deepEqual(await r.progress(1), { name_ok: true, l2_ok: true, i2_done: true });
});

test("giới hạn tần suất check: 15 lần/phút/thiết bị → 429; DM và thiết bị khác không bị ảnh hưởng; hết cửa sổ thì dùng lại được", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  try {
    const r = await room();
    for (let i = 0; i < 15; i++) await r.check(1, { kind: "l1", slot: 1, answer: `sai ${i}` });
    await rejects(r.check(1, { kind: "l1", slot: 1, answer: "Mã Tiểu Quân" }), 429, "RATE_LIMITED");
    assert.deepEqual(await r.progress(1), {}, "lần bị chặn không được chấm/ghi");
    assert.equal((await r.check(2, { kind: "l1", slot: 2, answer: "Trương Chấn" })).result.ok, true, "thiết bị khác không bị ảnh hưởng");
    assert.equal(((await r.svc.act(r.code, r.D, "check", { kind: "head", answer: "hoa hồng" })) as any).result.ok, true, "DM không bị giới hạn");
    // save_progress không bị giới hạn bởi quy tắc của check
    await r.save(1, { a: 1 });
    mock.timers.tick(61_000);
    assert.equal((await r.check(1, { kind: "l1", slot: 1, answer: "Mã Tiểu Quân" })).result.ok, true, "hết cửa sổ 60s thì chấm lại được");
  } finally { mock.timers.reset(); }
});

test("giới hạn tần suất tính riêng từng phòng", async () => {
  const a = await room(), b = await room();
  for (let i = 0; i < 15; i++) await a.check(1, { kind: "l1", slot: 1, answer: `sai ${i}` });
  await rejects(a.check(1, { kind: "l1", slot: 1, answer: "x" }), 429);
  assert.equal((await b.check(1, { kind: "l1", slot: 1, answer: "Mã Tiểu Quân" })).result.ok, true);
});

test("đủ 6 người vẫn ở màn chờ: chat đóng, phòng 'lobby', chưa chấm được; DM mở chat thì mới 'playing'", async () => {
  const r = await room({ openChat: false });
  const v: any = await r.svc.view(r.code, r.D);
  assert.equal(v.view.room.stage.chat, false);
  assert.equal(v.status, "lobby");
  assert.equal(v.view.players.filter((p: any) => p.holder).length, 6, "cả 6 người đã nhận vai");
  await rejects(r.check(1, { kind: "l1", slot: 1, answer: "Mã Tiểu Quân" }), 409);
  await r.open();
  const v2: any = await r.svc.view(r.code, r.D);
  assert.equal(v2.view.room.stage.chat, true);
  assert.equal(v2.status, "playing");
  assert.equal((await r.check(1, { kind: "l1", slot: 1, answer: "Mã Tiểu Quân" })).result.ok, true);
});

test("người vào lại / đổi máy sau khi đủ 6 người không làm chat tự mở", async () => {
  const r = await room({ openChat: false });
  await r.svc.act(r.code, r.D, "room.release", { seat: "3" });
  await r.svc.join(r.code, "3", "Người 3 (máy mới)");
  const v: any = await r.svc.view(r.code, r.D);
  assert.equal(v.view.room.stage.chat, false);
});
