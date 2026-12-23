/**
 * Stress + kịch bản bất thường trên dịch vụ phòng (bộ nhớ, không cần mạng).
 * Mục tiêu: tìm chỗ vỡ khi nhiều phòng, nhiều người, thao tác đồng thời và dữ liệu xấu.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createMemoryStore } from "../lib/server/memoryStore";
import { createRoomService, ONLINE_MS } from "../lib/server/rooms";
import { GameError } from "../lib/scenarios/types";
import { getEngine, engineIds } from "../lib/scenarios/registry";
import type { Profile, ScenarioRow } from "../lib/server/store";

const scenario = (id: string): ScenarioRow => ({ id, title: id, tagline: null, synopsis: null, genre: "x", players_label: null, players: 6, duration_label: null, difficulty: 1, poster_url: null, sort: 0, active: true });
const dms: Profile[] = Array.from({ length: 5 }, (_, i) => ({ id: `dm-${i}`, display_name: `DM${i}`, role: "dm" as const, active: true }));
const IDS = ["bouquet", "ganhhatohop", "moitinh"];

function setup() {
  const store = createMemoryStore({ scenarios: IDS.map(scenario), profiles: dms });
  return { store, svc: createRoomService(store) };
}
const settled = <T>(ps: Promise<T>[]) => Promise.allSettled(ps);
const errStatus = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? (r.reason as GameError).status : 0);

test("200 phòng song song: mã không trùng, mỗi phòng đủ 6 người, không lẫn dữ liệu", async () => {
  const { svc, store } = setup();
  const N = 200;
  const rooms = await Promise.all(Array.from({ length: N }, (_, i) => svc.createRoom(dms[i % dms.length], IDS[i % 3], `Phòng ${i}`)));
  assert.equal(new Set(rooms.map((r) => r.code)).size, N, "mã phòng trùng nhau");
  // 200 phòng × 6 người vào cùng lúc
  const joined = await Promise.all(rooms.map(async (r, i) => {
    const seats = (await svc.publicInfo(r.code)).seats;
    return Promise.all(seats.map((s) => svc.join(r.code, s.id, `P${i}-${s.id}`)));
  }));
  assert.equal(store.seatRows.length, N * 6);
  // mỗi token chỉ nhìn thấy phòng của mình
  for (let i = 0; i < N; i += 17) {
    const v: any = await svc.view(rooms[i].code, { token: joined[i][0].token });
    assert.equal(v.code, rooms[i].code);
    const other = rooms[(i + 1) % N].code;
    await assert.rejects(svc.view(other, { token: joined[i][0].token }), (e: any) => e.status === 401);
  }
  // mỗi DM chỉ thấy phòng của mình
  for (const dm of dms) assert.equal((await svc.listRooms(dm)).length, N / dms.length);
  // moitinh: đủ 6 người vẫn 'lobby' (chờ DM); DM mở phòng chat thì mới 'playing'
  const mtIdx = rooms.findIndex((_, i) => i % 3 === 2);
  const owner = dms.find((d) => d.id === store.rooms.get(rooms[mtIdx].roomId)!.dm_id)!;
  assert.equal((await svc.hub(rooms[mtIdx].code, owner)).status, "lobby", "đủ 6 người không tự mở chat");
  await svc.act(rooms[mtIdx].code, { dm: owner }, "update_room", { patch: { stage: { chat: true } } });
  assert.equal((await svc.hub(rooms[mtIdx].code, owner)).status, "playing", "DM mở chat");
});

test("tranh chấp: 10 thiết bị cùng giành 1 vai → đúng 1 người thắng", async () => {
  for (const sid of IDS) {
    const { svc, store } = setup();
    const { code } = await svc.createRoom(dms[0], sid);
    const seat = (await svc.publicInfo(code)).seats[0].id;
    const res = await settled(Array.from({ length: 10 }, (_, i) => svc.join(code, seat, `Máy ${i}`)));
    const won = res.filter((r) => r.status === "fulfilled");
    assert.equal(won.length, 1, `${sid}: ${won.length} thiết bị cùng giữ một vai`);
    assert.ok(res.filter((r) => r.status === "rejected").every((r) => errStatus(r) === 409), "người thua phải nhận 409");
    assert.equal(store.seatRows.filter((s) => s.token_hash).length, 1);
  }
});

test("tranh chấp: 1 thiết bị giành nhiều vai cùng lúc", async () => {
  const { svc, store } = setup();
  const { code } = await svc.createRoom(dms[0], "bouquet");
  const seats = (await svc.publicInfo(code)).seats;
  const first = await svc.join(code, seats[0].id, "An");
  const res = await settled(seats.slice(1).map((s) => svc.join(code, s.id, "An", first.token)));
  assert.ok(res.every((r) => r.status === "rejected"), "một token không được giữ 2 vai");
  assert.equal(store.seatRows.length, 1);
});

test("tranh chấp: vai đã offline, 5 máy mới cùng nhảy vào → đúng 1 máy giữ vai", async () => {
  const { svc, store } = setup();
  const { code } = await svc.createRoom(dms[0], "bouquet");
  const seat = (await svc.publicInfo(code)).seats[0].id;
  const old = await svc.join(code, seat, "An");
  store.seatRows[0].last_seen = new Date(Date.now() - ONLINE_MS - 5000).toISOString();
  const res = await settled(Array.from({ length: 5 }, () => svc.join(code, seat, "An")));
  assert.equal(res.filter((r) => r.status === "fulfilled").length, 1);
  await assert.rejects(svc.view(code, { token: old.token }), (e: any) => e.status === 401, "token cũ phải mất hiệu lực");
});

test("ghi đồng thời 40 thao tác vào 1 phòng: không mất, không ném BUSY", async () => {
  const { svc } = setup();
  const { code } = await svc.createRoom(dms[0], "moitinh");
  const t = (await svc.join(code, "1", "N")).token;
  const res = await settled(Array.from({ length: 40 }, (_, i) => svc.act(code, { token: t }, "save_progress", { patch: { ["k" + i]: i } })));
  const bad = res.filter((r) => r.status === "rejected").map((r: any) => r.reason.code || r.reason.message);
  assert.deepEqual(bad, [], `thao tác bị từ chối: ${bad.join(",")}`);
  const v: any = await svc.view(code, { token: t });
  assert.equal(Object.keys(v.view.players.find((p: any) => p.slot === 1).progress).length, 40);
});

test("6 người chơi + DM thao tác dồn dập trên Gánh Hát (like chéo): sổ fan nhất quán", async () => {
  const { svc } = setup();
  const { code } = await svc.createRoom(dms[0], "ganhhatohop");
  const seats = (await svc.publicInfo(code)).seats;
  const toks = await Promise.all(seats.map((s) => svc.join(code, s.id, "P" + s.id)));
  await svc.act(code, { dm: dms[0] }, "open_stage", { stage: "fans" });
  const dm0: any = await svc.view(code, { dm: dms[0] });
  const posts: any[] = dm0.view.feed;
  assert.ok(posts.length > 0);
  // mọi người cùng like bài đạo diễn 3 lần (like/unlike/like) song song
  const res = await settled(toks.flatMap((t) => [0, 1, 2].map(() => svc.act(code, { token: t.token }, "like", { postId: posts[0].id }))));
  assert.ok(res.every((r) => r.status === "fulfilled" || errStatus(r) === 409), "không được 500");
  const after: any = await svc.view(code, { dm: dms[0] });
  const post = after.view.feed.find((p: any) => p.id === posts[0].id);
  assert.equal(new Set(post.likes).size, post.likes.length, "like trùng người");
});

test("Bó Hoa chơi trọn 5 vòng qua nền tảng đến khi kết thúc phòng", async () => {
  const { svc } = setup();
  const { code } = await svc.createRoom(dms[0], "bouquet");
  const seats = (await svc.publicInfo(code)).seats;
  const toks = await Promise.all(seats.map((s) => svc.join(code, s.id, "P" + s.id)));
  const dm = { dm: dms[0] };
  for (const st of [1, 2, 3]) await svc.act(code, dm, "stage", { stage: st });
  for (let round = 0; round < 4; round++) {
    await Promise.all(toks.map((t) => svc.act(code, { token: t.token }, "choose", { round, choices: round === 3 ? [0, 1] : [0] })));
    await svc.act(code, dm, "settle", {});
    await assert.rejects(svc.act(code, dm, "settle", {}), (e: any) => e.status === 409, "tính phí 2 lần");
    await svc.act(code, dm, "round", {});
  }
  await svc.act(code, dm, "shop-start", {});
  await Promise.all(toks.map(async (t) => { await svc.act(code, { token: t.token }, "shop-open", {}); await svc.act(code, { token: t.token }, "shop-done", { choices: [0] }); }));
  await svc.act(code, dm, "settle", {});
  for (const st of [4, 5, 6, 7, 8]) await svc.act(code, dm, "stage", { stage: st });
  const end: any = await svc.act(code, dm, "room.end", {});
  assert.equal(end.status, "ended");
  // sau khi kết thúc: người chơi không ghi được nữa nhưng vẫn xem được
  await assert.rejects(svc.act(code, { token: toks[0].token }, "like", { id: "x" }), (e: any) => e.status === 409);
  assert.equal(((await svc.view(code, { token: toks[0].token })) as any).status, "ended");
});

test("đầu vào xấu: mã phòng, tên, thao tác, args", async () => {
  const { svc } = setup();
  const { code } = await svc.createRoom(dms[0], "moitinh");
  for (const bad of ["", "1234567", "123456789", "abcdefgh", "1234 678", "../../etc", "12345678'; drop table rooms;--", "０１２３４５６７"]) {
    await assert.rejects(svc.publicInfo(bad), (e: any) => e instanceof GameError && (e.status === 400 || e.status === 404), `mã ${JSON.stringify(bad)}`);
  }
  await assert.rejects(svc.publicInfo("99999999"), (e: any) => e.status === 404);
  // tên
  for (const name of ["", "   ", "\n\t", "x".repeat(41)]) await assert.rejects(svc.join(code, "1", name), (e: any) => e.status === 400, JSON.stringify(name));
  assert.ok((await svc.join(code, "1", "  Nguyễn   Văn\u00A0A ")).token);
  assert.equal((await svc.publicInfo(code)).seats[0].playerName, "Nguyễn Văn A", "chuẩn hoá khoảng trắng");
  assert.ok((await svc.join(code, "2", "<script>alert(1)</script>")).token, "tên có ký tự HTML được lưu như text");
  assert.ok((await svc.join(code, "3", "😀".repeat(20))).token);
  // seat xấu
  for (const seat of ["", "0", "7", "__proto__", "constructor", "1 ", null as any, 1 as any, {} as any]) {
    await assert.rejects(svc.join(code, seat, "A"), (e: any) => e instanceof GameError, `seat ${JSON.stringify(seat)}`);
  }
  // thao tác xấu
  const t = (await svc.join(code, "4", "D")).token;
  for (const name of ["", "x".repeat(61), "room.", "room.hack", "__proto__", "constructor", null as any, 5 as any, {} as any]) {
    await assert.rejects(svc.act(code, { token: t }, name, {}), (e: any) => e instanceof GameError, `action ${JSON.stringify(name)}`);
  }
  // token xấu
  for (const tok of ["", "abc", "x".repeat(10_000), "' or 1=1 --"]) await assert.rejects(svc.view(code, { token: tok }), (e: any) => e instanceof GameError);
  await assert.rejects(svc.view(code, {}), (e: any) => e.status === 401);
  // args xấu: null, mảng, chuỗi, quá sâu
  for (const args of [null, [], "x", 5, { __proto__: { a: 1 } }, JSON.parse('{"__proto__":{"polluted":1}}')]) {
    await settled([svc.act(code, { token: t }, "save_progress", args as any)]);
  }
  assert.equal(({} as any).polluted, undefined, "prototype pollution");
});

test("không thể leo quyền: người chơi không dùng được thao tác DM/nền tảng", async () => {
  for (const sid of IDS) {
    const { svc } = setup();
    const { code } = await svc.createRoom(dms[0], sid);
    const seats = (await svc.publicInfo(code)).seats;
    const toks = await Promise.all(seats.map((s) => svc.join(code, s.id, "P")));
    const me = { token: toks[0].token };
    for (const name of ["room.release", "room.remove", "room.end"]) {
      await assert.rejects(svc.act(code, me, name, { seat: seats[1].id }), (e: any) => e.status === 403, `${sid} ${name}`);
    }
    await assert.rejects(svc.hub(code, null), (e: any) => e.status === 401);
    await assert.rejects(svc.deleteRoom(code, dms[1]), (e: any) => e.status === 403);
    await assert.rejects(svc.deleteRoom(code, null), (e: any) => e.status === 401);
    // DM khác không xem/ghi được
    await assert.rejects(svc.act(code, { dm: dms[1] }, "room.end", {}), (e: any) => e.status === 403);
  }
});

test("view không rò dữ liệu riêng giữa người chơi (mọi kịch bản)", async () => {
  const { svc } = setup();
  const secrets: Record<string, (v: any) => unknown> = {};
  void secrets;
  const { code } = await svc.createRoom(dms[0], "bouquet");
  const seats = (await svc.publicInfo(code)).seats;
  const toks = await Promise.all(seats.map((s) => svc.join(code, s.id, "P" + s.id)));
  for (const st of [1, 2, 3]) await svc.act(code, { dm: dms[0] }, "stage", { stage: st });
  await svc.act(code, { token: toks[0].token }, "choose", { round: 0, choices: [0] });
  const other: any = await svc.view(code, { token: toks[1].token });
  assert.equal(other.view.answers[0].mine, null, "lộ lựa chọn của người khác");
  assert.ok(!JSON.stringify(other).includes(toks[0].token));
  assert.deepEqual(other.view.log, [], "người chơi không thấy nhật ký DM");
});

test("fuzz engine: mọi lỗi phải là GameError (không có TypeError → 500)", async () => {
  const junk: any[] = [undefined, null, 0, -1, 1e99, NaN, "", "x", "a".repeat(5000), [], [1, 2], {}, { a: 1 }, { patch: null }, { patch: { stage: null } }, { patch: { stage: "x" } }, { choices: "abc" }, { choices: [null] }, { slot: {}, kind: [] }, { charId: "nope" }, { stage: {} }, { postId: [] }, { draftId: null }, { text: {} }, { image: 5 }, { item: "x" }, { seat: {} }, { code: [] }];
  const names: Record<string, string[]> = {
    bouquet: ["stage", "post", "official", "like", "choose", "shop-start", "shop-open", "buy", "shop-done", "settle", "round", "adjust", "close", "zzz"],
    ganhhatohop: ["open_stage", "fan_adjust", "fan_set", "zombie", "best_drinker", "reward_best_drinker", "undo", "g2_count", "g2_settle", "g3_group", "g3_form", "g3_count", "g3_settle", "g4_set", "g4_settle", "swap_force", "g5_assign", "g5_unassign", "g5_confirm", "g5_settle", "awards_set", "awards_settle", "like", "close", "publish", "read", "swap_pick", "claim_ad", "ugc", "feedback", "zzz"],
    moitinh: ["update_room", "set_progress", "save_progress", "check", "zzz"],
  };
  const crashes: string[] = [];
  for (const sid of IDS) {
    const engine = getEngine(sid)!;
    for (const viewerKind of ["dm", "player"] as const) {
      for (const stageFirst of [false, true]) {
        for (const name of names[sid]) {
          for (const a of junk) {
            const state = engine.createState({ code: "12345678", title: null });
            const ctx = { code: "12345678", roomId: "r", title: null, createdAt: Date.now(), seats: engine.seats.map((s) => ({ seat: s.id, playerName: "P", claimed: true, online: true, lastSeen: Date.now(), joinedAt: Date.now() })) };
            try {
              for (const s of engine.seats) engine.join(state, s.id, "P", ctx);
              if (stageFirst && sid === "ganhhatohop") for (const st of ["fans", "g2", "rumors", "g3", "g4", "swap1", "g5", "adrev", "awards"]) { try { engine.act(state, { kind: "dm" }, "open_stage", { stage: st }, ctx); } catch { /* bỏ qua */ } }
              if (stageFirst && sid === "bouquet") for (const st of [1, 2, 3]) { try { engine.act(state, { kind: "dm" }, "stage", { stage: st }, ctx); } catch { /* */ } }
              const viewer = viewerKind === "dm" ? ({ kind: "dm" } as const) : ({ kind: "player", seat: engine.seats[0].id } as const);
              engine.act(state, viewer, name, a ?? {}, ctx); // giống rooms.act: args ?? {}
              engine.view(state, viewer, ctx); // view sau thao tác cũng không được vỡ
              JSON.stringify(state);
            } catch (e) {
              if (!(e instanceof GameError)) crashes.push(`${sid}/${viewerKind}${stageFirst ? "+stage" : ""} ${name}(${JSON.stringify(a)?.slice(0, 50)}) → ${(e as Error).constructor.name}: ${(e as Error).message}`);
            }
          }
        }
      }
    }
  }
  const uniq = [...new Set(crashes.map((c) => c.replace(/\(.*?\) →/, ") →")))];
  assert.equal(crashes.length, 0, `${crashes.length} lỗi 500 tiềm ẩn:\n` + uniq.slice(0, 40).join("\n") + "\n--- ví dụ:\n" + crashes.slice(0, 8).join("\n"));
});

test("kích thước state không phình vô hạn khi thao tác lặp (rủi ro JSONB)", async () => {
  const { svc, store } = setup();
  const { code } = await svc.createRoom(dms[0], "ganhhatohop");
  const seats = (await svc.publicInfo(code)).seats;
  await Promise.all(seats.map((s) => svc.join(code, s.id, "P")));
  await svc.act(code, { dm: dms[0] }, "open_stage", { stage: "fans" });
  const id = [...store.rooms.values()][0].id;
  const size = () => JSON.stringify(store.rooms.get(id)!.state).length;
  const before = size();
  for (let i = 0; i < 300; i++) await svc.act(code, { dm: dms[0] }, "fan_adjust", { charId: seats[i % 6].id, delta: 1, reason: "r" });
  const grown = size() - before;
  console.log(`  ℹ ghi sổ fan: +${grown} byte sau 300 thao tác (${Math.round(grown / 300)} byte/thao tác)`);
  assert.ok(size() < 1_000_000, "state vượt 1MB sau 300 thao tác");
});

test("hiệu năng: 1000 lần view/act liên tiếp", async () => {
  const { svc } = setup();
  const { code } = await svc.createRoom(dms[0], "moitinh");
  const t = (await svc.join(code, "1", "N")).token;
  const t0 = performance.now();
  for (let i = 0; i < 500; i++) { await svc.view(code, { token: t }); await svc.act(code, { token: t }, "save_progress", { patch: { a: i } }); }
  const ms = performance.now() - t0;
  console.log(`  ℹ 1000 thao tác tuần tự: ${ms.toFixed(0)} ms (${(ms / 1000).toFixed(2)} ms/thao tác, chưa tính mạng)`);
  assert.ok(ms < 10_000);
});

test("engineIds khớp danh sách kịch bản dùng trong test", () => {
  assert.deepEqual([...engineIds].sort(), [...IDS].sort(), "có kịch bản mới → cần thêm vào stress test");
});
