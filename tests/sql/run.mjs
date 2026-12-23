// Kiểm tra migration Supabase trên Postgres nhúng (PGlite), giả lập phần auth/realtime của Supabase.
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const db = new PGlite();
const sql = await readFile(new URL("../../supabase/migrations/0001_platform.sql", import.meta.url), "utf8");

await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth; create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema realtime; create table realtime.messages (id int);
  create publication supabase_realtime;
  -- Bảng cũ của 3 app, để kiểm tra phần dọn dẹp
  create table public.rooms (id uuid primary key, invite_code text);
  create table public.game_rooms (code text primary key);
  create function public.mutate_game_room(text, jsonb) returns jsonb language sql as $$ select null::jsonb $$;
`);

await db.exec(sql);
await db.exec(sql); // chạy lại phải được

const one = async (q, p) => (await db.query(q, p)).rows[0];
const uid = "11111111-1111-1111-1111-111111111111";
await db.query("insert into auth.users values ($1)", [uid]);
await db.query("insert into public.profiles (id, display_name) values ($1, 'DM Test')", [uid]);

assert.equal((await one("select count(*)::int n from public.scenarios")).n, 3);
assert.equal((await one("select to_regclass('public.game_rooms') t")).t, null, "bảng cũ đã bị xóa");

const room = await one(
  "insert into public.rooms (code, scenario_id, dm_id, state) values ('12345678','bouquet',$1,'{\"a\":1}') returning id, version",
  [uid],
);
let sig = await one("select version from public.room_signals where room_id=$1", [room.id]);
assert.equal(sig.version, 0, "trigger tạo tín hiệu khi tạo phòng");

const hash = "a".repeat(64);
let v = await one("select public.commit_room($1, 0, '{\"a\":2}', 'playing', $2) v", [room.id, { op: "claim", seat: "s1", name: "An", token_hash: hash }]);
assert.equal(v.v, 1);
assert.equal((await one("select status, state->>'a' a from public.rooms where id=$1", [room.id])).a, "2");
assert.equal((await one("select player_name, token_hash from public.room_seats where room_id=$1", [room.id])).token_hash, hash);
sig = await one("select version from public.room_signals where room_id=$1", [room.id]);
assert.equal(sig.version, 1, "tín hiệu cập nhật theo version");

v = await one("select public.commit_room($1, 0, '{}', null, null) v", [room.id]);
assert.equal(v.v, null, "sai version thì không ghi");

v = await one("select public.commit_room($1, 1, '{\"a\":3}', null, $2) v", [room.id, { op: "claim", seat: "s1", name: "An 2", token_hash: "b".repeat(64) }]);
assert.equal(v.v, 2);
assert.equal((await one("select player_name from public.room_seats where room_id=$1 and seat='s1'", [room.id])).player_name, "An 2");

v = await one("select public.commit_room($1, 2, '{}', 'ended', $2) v", [room.id, { op: "release", seat: "s1" }]);
assert.equal(v.v, 3);
const r = await one("select status, ended_at from public.rooms where id=$1", [room.id]);
assert.equal(r.status, "ended"); assert.ok(r.ended_at);
assert.equal((await one("select token_hash from public.room_seats where seat='s1'")).token_hash, null);

v = await one("select public.commit_room($1, 3, '{}', 'playing', $2) v", [room.id, { op: "remove", seat: "s1" }]);
assert.equal((await one("select ended_at from public.rooms where id=$1", [room.id])).ended_at, null, "mở lại phòng xóa ended_at");
assert.equal((await one("select count(*)::int n from public.room_seats")).n, 0);

await assert.rejects(db.query("select public.commit_room($1, 4, '{}', null, '{\"op\":\"boom\"}')", [room.id]), /invalid seat op/);
await assert.rejects(db.query("insert into public.rooms (code, scenario_id, dm_id) values ('123','bouquet',$1)", [uid]), /check/);

// RLS: anon chỉ đọc được scenarios và room_signals
await db.exec("set role anon");
assert.equal((await one("select count(*)::int n from public.scenarios")).n, 3);
assert.equal((await one("select count(*)::int n from public.room_signals")).n, 1);
await assert.rejects(db.query("select * from public.rooms"), /permission denied/);
await assert.rejects(db.query("select public.commit_room($1, 4, '{}', null, null)", [room.id]), /permission denied/);
await db.exec("reset role");

await db.query("delete from public.rooms where id=$1", [room.id]);
assert.equal((await one("select count(*)::int n from public.room_signals")).n, 0, "xóa phòng xóa luôn tín hiệu");

// Migration 0002: đổi tên kịch bản trên DB cũ, không xóa phòng, chạy lại được
await db.query("update public.scenarios set title = 'Mối Tình Đẫm Máu' where id = 'moitinh'");
const rename = await readFile(new URL("../../supabase/migrations/0002_rename_moitinh.sql", import.meta.url), "utf8");
const roomsBefore = (await one("select count(*)::int n from public.rooms")).n;
await db.exec(rename);
await db.exec(rename);
assert.equal((await one("select title from public.scenarios where id = 'moitinh'")).title, "Mối Tình Thiên Niên Kỷ");
assert.equal((await one("select title from public.scenarios where id = 'bouquet'")).title, "Mười Năm Tựa Một Bó Hoa", "không đụng kịch bản khác");
assert.equal((await one("select count(*)::int n from public.rooms")).n, roomsBefore, "migration 0002 không xóa phòng");

// Migration 0003: mô tả mới, chạy lại được, không đụng kịch bản khác
const desc = await readFile(new URL("../../supabase/migrations/0003_moitinh_description.sql", import.meta.url), "utf8");
await db.exec(desc);
await db.exec(desc);
const mt = await one("select tagline, synopsis from public.scenarios where id = 'moitinh'");
assert.match(mt.tagline, /Năm 2000/);
assert.doesNotMatch(mt.tagline + mt.synopsis, /OICQ|đẫm máu/i, "mô tả không còn nhắc tên cũ");
assert.match((await one("select synopsis from public.scenarios where id = 'bouquet'")).synopsis, /Năm 18 tuổi/, "không đụng kịch bản khác");

console.log("SQL OK");
