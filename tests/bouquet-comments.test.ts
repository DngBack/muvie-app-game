/**
 * Bình luận Bouquet qua dịch vụ phòng (bộ nhớ): bình luận không phát tín hiệu "phòng đổi" khi đọc,
 * không lọt vào view live, và bị giới hạn tần suất.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createMemoryStore } from "../lib/server/memoryStore";
import { createRoomService } from "../lib/server/rooms";
import type { Profile, ScenarioRow } from "../lib/server/store";

const scenario: ScenarioRow = { id: "bouquet", title: "b", tagline: null, synopsis: null, genre: "x", players_label: null, players: 6, duration_label: null, difficulty: 1, poster_url: null, sort: 0, active: true };
const dm: Profile = { id: "dm", display_name: "DM", role: "dm", active: true };

async function room() {
  const store = createMemoryStore({ scenarios: [scenario], profiles: [dm] });
  const svc = createRoomService(store);
  const { code, roomId } = await svc.createRoom(dm, "bouquet");
  const seats = (await svc.publicInfo(code)).seats.map((s) => s.id);
  const tok: string[] = [];
  for (const s of seats) tok.push((await svc.join(code, s, `P${s}`)).token);
  await svc.act(code, { dm }, "stage", { stage: 1 });
  const version = () => store.rooms.get(roomId)!.version;
  return { svc, code, tok, version };
}

test("bình luận: gửi thì tăng version (lưu xuống phòng); đọc bằng 'comments' thì KHÔNG đổi version", async () => {
  const { svc, code, tok, version } = await room();
  const v0 = version();
  const sent: any = await svc.act(code, { token: tok[0] }, "comment", { id: "story-1", text: "Xin chào" });
  assert.equal(sent.result.comment.text, "Xin chào");
  assert.equal(version(), v0 + 1);
  const v1 = version();
  const read: any = await svc.act(code, { token: tok[1] }, "comments", {});
  assert.equal(read.result.comments["story-1"].length, 1);
  assert.equal(version(), v1, "đọc bình luận không được ghi phòng (không phát Realtime)");
});

test("bình luận không nằm trong view live của bất kỳ ai, kể cả sau khi có người bình luận", async () => {
  const { svc, code, tok } = await room();
  await svc.act(code, { token: tok[0] }, "comment", { id: "story-1", text: "chuỗi-riêng-tư-xyz" });
  for (const caller of [{ dm }, { token: tok[1] }, { token: tok[0] }]) {
    const v: any = await svc.view(code, caller);
    assert.ok(!JSON.stringify(v).includes("chuỗi-riêng-tư-xyz"), "bình luận lọt vào view live");
  }
});

test("bình luận: tối đa 12 lần/phút/thiết bị (429); thiết bị khác và thao tác khác không bị ảnh hưởng", async () => {
  const { svc, code, tok } = await room();
  for (let i = 0; i < 12; i++) await svc.act(code, { token: tok[0] }, "comment", { id: "story-1", text: "c" + i });
  await assert.rejects(svc.act(code, { token: tok[0] }, "comment", { id: "story-1", text: "thừa" }), (e: any) => e.status === 429 && e.code === "RATE_LIMITED");
  await svc.act(code, { token: tok[1] }, "comment", { id: "story-1", text: "máy khác" });
  await svc.act(code, { token: tok[0] }, "like", { id: "story-1" });
  await svc.act(code, { token: tok[0] }, "comments", {});
});

test("người chơi không xóa được bình luận của người khác; DM xóa được", async () => {
  const { svc, code, tok } = await room();
  const c: any = await svc.act(code, { token: tok[0] }, "comment", { id: "story-1", text: "của A" });
  const commentId = c.result.comment.id;
  await assert.rejects(svc.act(code, { token: tok[1] }, "comment-delete", { id: "story-1", commentId }), (e: any) => e.status === 403);
  await svc.act(code, { dm }, "comment-delete", { id: "story-1", commentId });
  const read: any = await svc.act(code, { dm }, "comments", {});
  assert.deepEqual(read.result.comments["story-1"], []);
});
