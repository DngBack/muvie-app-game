import { test } from "node:test";
import assert from "node:assert/strict";
import { createMemoryStore } from "../lib/server/memoryStore";
import { createRoomService, ONLINE_MS } from "../lib/server/rooms";
import type { Profile, ScenarioRow } from "../lib/server/store";

const scenario = (id: string, players = 6): ScenarioRow => ({ id, title: id, tagline: null, synopsis: null, genre: "x", players_label: null, players, duration_label: null, difficulty: 1, poster_url: null, sort: 0, active: true });
const dmA: Profile = { id: "dm-a", display_name: "A", role: "dm", active: true };
const dmB: Profile = { id: "dm-b", display_name: "B", role: "dm", active: true };
const admin: Profile = { id: "admin", display_name: "Admin", role: "admin", active: true };
const inactive: Profile = { id: "dm-x", display_name: "X", role: "dm", active: false };

function setup() {
  const store = createMemoryStore({ scenarios: [scenario("bouquet"), scenario("ganhhatohop"), scenario("moitinh")], profiles: [dmA, dmB, admin, inactive] });
  return { store, svc: createRoomService(store) };
}
const rejects = (p: Promise<unknown>, status: number, re?: RegExp) =>
  assert.rejects(p, (e: any) => { assert.equal(e.status, status, e.message); if (re) assert.match(e.message, re); return true; });

test("chỉ DM active mới tạo phòng; mã 8 số", async () => {
  const { svc } = setup();
  await rejects(svc.createRoom(null, "bouquet"), 401);
  await rejects(svc.createRoom(inactive, "bouquet"), 401);
  await rejects(svc.createRoom(dmA, "khong-co"), 404);
  const { code } = await svc.createRoom(dmA, "bouquet", "  Bàn số 3  ");
  assert.match(code, /^\d{8}$/);
  const info = await svc.publicInfo(code);
  assert.equal(info.title, "Bàn số 3");
  assert.equal(info.seats.length, 6);
  assert.ok(info.seats.every((s) => !s.taken));
});

test("DM chỉ điều khiển phòng của mình; admin xem mọi phòng", async () => {
  const { svc } = setup();
  const { code } = await svc.createRoom(dmA, "bouquet");
  await rejects(svc.view(code, { dm: dmB }), 403);
  await rejects(svc.view(code, {}), 401);
  assert.equal((await svc.view(code, { dm: admin }) as any).viewer.kind, "dm");
  assert.equal((await svc.listRooms(dmB)).length, 0);
  assert.equal((await svc.listRooms(dmA)).length, 1);
  assert.equal((await svc.listRooms(admin)).length, 1);
  await rejects(svc.deleteRoom(code, dmB), 403);
});

test("người chơi vào vai, văng ra vào lại bằng token, đổi máy khi máy cũ offline", async () => {
  const { svc, store } = setup();
  const { code } = await svc.createRoom(dmA, "bouquet");
  const seat = (await svc.publicInfo(code)).seats[0].id;
  await rejects(svc.join(code, seat, "   "), 400);
  await rejects(svc.join(code, "khong-co", "An"), 400);
  const first = await svc.join(code, seat, "An");
  assert.ok(first.token.length > 20);
  // view như người chơi
  const v: any = await svc.view(code, { token: first.token });
  assert.deepEqual(v.viewer, { kind: "player", seat });
  assert.equal(v.view.who, seat);
  // không lộ token/hash trong view
  assert.ok(!JSON.stringify(v).includes(first.token));
  // vào lại cùng máy → cùng token
  assert.equal((await svc.join(code, seat, "An", first.token)).token, first.token);
  // máy khác khi máy cũ online → bị chặn
  await rejects(svc.join(code, seat, "An"), 409, /Giải phóng/);
  // máy cũ offline → cấp token mới, token cũ mất hiệu lực
  store.seatRows[0].last_seen = new Date(Date.now() - ONLINE_MS - 1000).toISOString();
  const second = await svc.join(code, seat, "An mới");
  assert.notEqual(second.token, first.token);
  await rejects(svc.view(code, { token: first.token }), 401, /chọn lại/);
  assert.equal((await svc.publicInfo(code)).seats[0].playerName, "An mới");
  // token đang giữ vai này không nhận được vai khác
  const other = (await svc.publicInfo(code)).seats[1].id;
  await rejects(svc.join(code, other, "An", second.token), 409, /vai khác/);
});

test("DM giải phóng thiết bị; gỡ vai theo luật kịch bản; since trả unchanged", async () => {
  const { svc } = setup();
  const { code } = await svc.createRoom(dmA, "bouquet");
  const seat = (await svc.publicInfo(code)).seats[0].id;
  const p = await svc.join(code, seat, "An");
  const v1: any = await svc.view(code, { dm: dmA });
  assert.equal((await svc.view(code, { dm: dmA }, v1.version) as any).unchanged, true);
  await rejects(svc.act(code, { token: p.token }, "room.release", { seat }), 403);
  await svc.act(code, { dm: dmA }, "room.release", { seat });
  await rejects(svc.view(code, { token: p.token }), 401);
  const hub = await svc.hub(code, dmA);
  assert.equal(hub.seats[0].taken, true);
  assert.equal(hub.seats[0].claimed, false);
  // vào lại ngay được vì không còn máy giữ vai
  const back = await svc.join(code, seat, "An");
  assert.ok(back.token);
  // gỡ hẳn trước khai máy (bouquet cho phép ở mốc 0)
  await svc.act(code, { dm: dmA }, "room.remove", { seat });
  assert.equal((await svc.publicInfo(code)).seats[0].taken, false);
  const after: any = await svc.view(code, { dm: dmA });
  assert.equal(after.view.players[seat], undefined);
});

test("bouquet: luật engine chạy qua nền tảng, trạng thái phòng đổi theo", async () => {
  const { svc } = setup();
  const { code } = await svc.createRoom(dmA, "bouquet");
  const seats = (await svc.publicInfo(code)).seats;
  await rejects(svc.act(code, { dm: dmA }, "stage", { stage: 1 }), 409, /sáu người/);
  const tokens = [];
  for (const s of seats) tokens.push((await svc.join(code, s.id, "P " + s.name)).token);
  await rejects(svc.act(code, { token: tokens[0] }, "stage", { stage: 1 }), 403);
  const r: any = await svc.act(code, { dm: dmA }, "stage", { stage: 1 });
  assert.equal(r.status, "playing");
  assert.equal(r.view.stage, 1);
  assert.equal((await svc.hub(code, dmA)).status, "playing");
  // kết thúc phòng từ trang quản lý
  const end: any = await svc.act(code, { dm: dmA }, "room.end", {});
  assert.equal(end.status, "ended");
  assert.equal(end.view.closed, true);
  // phòng kết thúc: không nhận người mới, người cũ vẫn xem được
  assert.equal((await svc.view(code, { token: tokens[0] }) as any).view.closed, true);
  await rejects(svc.act(code, { dm: dmA }, "room.remove", { seat: seats[0].id }), 409);
});

test("ganhhatohop: fan khởi điểm, trợ lực công khai, online lấy từ ghế", async () => {
  const { svc } = setup();
  const { code } = await svc.createRoom(dmA, "ganhhatohop");
  const seat = (await svc.publicInfo(code)).seats[0].id;
  const p = await svc.join(code, seat, "Bình");
  const dmView: any = await svc.view(code, { dm: dmA });
  const me = dmView.view.players.find((x: any) => x.id === seat);
  assert.equal(me.joined, true);
  assert.equal(me.online, true);
  assert.ok(me.fans > 0);
  await rejects(svc.publicAct(code, "help", { charId: seat, helper: "f1" }), 409, /chưa mở/);
  await svc.act(code, { dm: dmA }, "open_stage", { stage: "fans" });
  const pv: any = await svc.view(code, { token: p.token });
  assert.ok(pv.view.messages.some((m: any) => /Chào mừng/.test(m.text)));
  const h = await svc.publicAct(code, "help", { charId: seat, helper: "f1" });
  assert.deepEqual(h.result, { count: 1 });
  await rejects(svc.publicAct(code, "help", { charId: seat, helper: "f1" }), 409, /rồi/);
  // undo không đụng fan khởi điểm
  const before = (await svc.view(code, { dm: dmA }) as any).view.players.find((x: any) => x.id === seat).fans;
  await svc.act(code, { dm: dmA }, "undo", {});
  const after = (await svc.view(code, { dm: dmA }) as any).view.players.find((x: any) => x.id === seat).fans;
  assert.ok(after < before);
  await rejects(svc.act(code, { dm: dmA }, "undo", {}), 409, /Không còn/);
  // engine này không cho gỡ vai
  await rejects(svc.act(code, { dm: dmA }, "room.remove", { seat }), 409, /Giải phóng/);
});

test("moitinh: đủ 6 người vẫn chờ DM mở chat, tiến độ chỉ mình thấy, chấm sai không ghi phòng, chấm đúng server ghi cờ", async () => {
  const { svc, store } = setup();
  const { code } = await svc.createRoom(dmA, "moitinh");
  const tokens: string[] = [];
  for (let i = 1; i <= 6; i++) tokens.push((await svc.join(code, String(i), "N" + i)).token);
  const dm0: any = await svc.view(code, { dm: dmA });
  assert.equal(dm0.view.room.stage.chat, false, "đủ 6 người KHÔNG tự mở chat");
  assert.equal(dm0.status, "lobby");
  await svc.act(code, { dm: dmA }, "update_room", { patch: { stage: { chat: true } } });
  const dm: any = await svc.view(code, { dm: dmA });
  assert.equal(dm.view.room.stage.chat, true, "DM mở chat");
  assert.equal(dm.status, "playing");
  // name_ok là cờ do server cấp khi chấm đúng: người chơi tự gửi thì bị bỏ (chi tiết: tests/moitinh.test.ts)
  await svc.act(code, { token: tokens[0] }, "save_progress", { patch: { name_ok: true, name_attempts: 2, "bad key!": 1 } });
  const p1: any = await svc.view(code, { token: tokens[0] });
  assert.deepEqual(p1.view.players.find((p: any) => p.slot === 1).progress, { name_attempts: 2 });
  const p2: any = await svc.view(code, { token: tokens[1] });
  assert.deepEqual(p2.view.players.find((p: any) => p.slot === 1).progress, {}, "không thấy tiến độ người khác");
  const v = store.rooms.get(dm.roomId)!.version;
  const wrong: any = await svc.act(code, { token: tokens[0] }, "check", { kind: "l1", slot: 1, answer: "sai" });
  assert.deepEqual(wrong.result, { ok: false });
  assert.equal(store.rooms.get(dm.roomId)!.version, v, "chấm sai không ghi phòng");
  const right: any = await svc.act(code, { token: tokens[0] }, "check", { kind: "l1", slot: 1, answer: "ma tieu quan" });
  assert.deepEqual(right.result, { ok: true });
  assert.equal(store.rooms.get(dm.roomId)!.version, v + 1, "đáp án đúng lần đầu: server ghi cờ name_ok (1 lần ghi)");
  const p1b: any = await svc.view(code, { token: tokens[0] });
  assert.equal(p1b.view.players.find((p: any) => p.slot === 1).progress.name_ok, true);
  await rejects(svc.act(code, { token: tokens[0] }, "update_room", { patch: { ending: "off" } }), 403);
  await svc.act(code, { dm: dmA }, "update_room", { patch: { closed_at: new Date().toISOString() } });
  assert.equal((await svc.hub(code, dmA)).status, "ended");
  await svc.act(code, { dm: dmA }, "update_room", { patch: { closed_at: null } });
  assert.equal((await svc.hub(code, dmA)).status, "playing", "DM mở lại phòng");
  // closed_at sai định dạng: 400 (không phải 500) và phòng giữ nguyên
  for (const bad of ["not-a-date", "2026-13-45", {}]) await rejects(svc.act(code, { dm: dmA }, "update_room", { patch: { closed_at: bad } }), 400);
  assert.equal((await svc.hub(code, dmA)).status, "playing", "closed_at sai không làm đổi phòng");
});

test("ghi đồng thời: không mất thao tác nào", async () => {
  const { svc } = setup();
  const { code } = await svc.createRoom(dmA, "moitinh");
  const t = (await svc.join(code, "1", "N")).token;
  await Promise.all(Array.from({ length: 5 }, (_, i) => svc.act(code, { token: t }, "save_progress", { patch: { ["k" + i]: i } })));
  const v: any = await svc.view(code, { token: t });
  assert.equal(Object.keys(v.view.players.find((p: any) => p.slot === 1).progress).length, 5);
});

test("xóa phòng", async () => {
  const { svc } = setup();
  const { code } = await svc.createRoom(dmA, "bouquet");
  await svc.deleteRoom(code, dmA);
  await rejects(svc.publicInfo(code), 404);
});
