/**
 * Ngân sách truy vấn DB cho các đường nóng. Mỗi lượt truy vấn Supabase tốn ~150ms (đo trên bản deploy),
 * nên số lượt truy vấn chính là độ trễ. Thêm một truy vấn thừa vào đường nóng sẽ làm test này đỏ.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createMemoryStore } from "../lib/server/memoryStore";
import { createRoomService } from "../lib/server/rooms";
import type { Profile, ScenarioRow, Store } from "../lib/server/store";

const scenario = (id: string): ScenarioRow => ({ id, title: id, tagline: null, synopsis: null, genre: "x", players_label: null, players: 6, duration_label: null, difficulty: 1, poster_url: null, sort: 0, active: true });
const dm: Profile = { id: "dm", display_name: "DM", role: "dm", active: true };

/** Store bọc để đếm số lần gọi từng phương thức. */
function counting() {
  const inner = createMemoryStore({ scenarios: ["bouquet", "ganhhatohop", "moitinh"].map(scenario), profiles: [dm] });
  const calls: string[] = [];
  const store = new Proxy(inner, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver);
      return typeof v === "function" && typeof prop === "string" ? (...a: unknown[]) => { calls.push(prop); return (v as (...x: unknown[]) => unknown)(...a); } : v;
    },
  }) as Store;
  const count = async <T>(fn: () => Promise<T>) => { calls.length = 0; const r = await fn(); return { r, calls: [...calls] }; };
  return { svc: createRoomService(store), count };
}

async function setup(scenarioId: string) {
  const { svc, count } = counting();
  const { code } = await svc.createRoom(dm, scenarioId);
  const seats = (await svc.publicInfo(code)).seats.map((s) => s.id);
  const tok: string[] = [];
  for (const s of seats) tok.push((await svc.join(code, s, `P${s}`)).token);
  return { svc, count, code, tok, seats };
}

test("view của người chơi: 1 lượt truy vấn (không ghi last_seen khi vừa mới hoạt động)", async () => {
  for (const id of ["bouquet", "ganhhatohop", "moitinh"]) {
    const { svc, count, code, tok } = await setup(id);
    const { calls } = await count(() => svc.view(code, { token: tok[0] }));
    assert.deepEqual(calls, ["getRoomWithSeats"], `${id}: ${calls}`);
    const again = await count(() => svc.view(code, { token: tok[0] }, 0));
    assert.deepEqual(again.calls, ["getRoomWithSeats"], `${id} since: ${again.calls}`);
  }
});

test("view của DM: 1 lượt truy vấn", async () => {
  const { svc, count, code } = await setup("moitinh");
  const { calls } = await count(() => svc.view(code, { dm }));
  assert.deepEqual(calls, ["getRoomWithSeats"]);
});

test("thao tác ghi (act): đọc 1 + ghi 1 = 2 lượt, không đọc lại ghế sau khi ghi", async () => {
  const { svc, count, code, tok } = await setup("moitinh");
  const { calls } = await count(() => svc.act(code, { token: tok[0] }, "save_progress", { patch: { a: 1 } }));
  assert.deepEqual(calls, ["getRoomWithSeats", "commit"]);
});

test("thao tác chỉ đọc (check): 1 lượt, không ghi", async () => {
  const { svc, count, code, tok } = await setup("moitinh");
  await svc.act(code, { dm }, "update_room", { patch: { stage: { chat: true } } });
  const { calls } = await count(() => svc.act(code, { token: tok[0] }, "check", { kind: "l1", slot: 1, answer: "sai" }));
  assert.deepEqual(calls, ["getRoomWithSeats"]);
});

test("nhận vai mới: 2 lượt (đọc + ghi)", async () => {
  const { svc, count } = counting();
  const { code } = await svc.createRoom(dm, "moitinh");
  const { calls } = await count(() => svc.join(code, "1", "An"));
  assert.deepEqual(calls, ["getRoomWithSeats", "commit"]);
});

test("màn chọn vai (làm mới mỗi 5 giây mỗi người): tối đa 2 lượt (phòng + kịch bản; kịch bản được cache ở Supabase store)", async () => {
  const { svc, count, code } = await setup("moitinh");
  const { calls } = await count(() => svc.publicInfo(code));
  assert.ok(calls.length <= 2, `${calls}`);
  assert.equal(calls[0], "getRoomWithSeats");
});
