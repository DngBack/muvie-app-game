#!/usr/bin/env node
/**
 * Kiểm thử đầu-cuối trên server đang chạy + Supabase thật.
 *   npm run dev            (cửa sổ khác)
 *   npm run test:e2e       (mặc định http://localhost:3000, đổi bằng E2E_BASE)
 *
 * Tự tạo 4 tài khoản DM tạm (2 DM, 1 admin, 1 bị khóa) và xóa sạch phòng + tài khoản khi xong.
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { randomBytes } from "node:crypto";

const BASE = process.env.E2E_BASE || "http://localhost:3000";
const URL_ = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const admin = createClient(URL_, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

// ------------------------------------------------------------------ tiện ích
let passed = 0, failed = 0, group = "";
const failures = [];
const section = (name) => { group = name; console.log(`\n■ ${name}`); };
async function t(name, fn) {
  try { await fn(); passed++; console.log(`  ✔ ${name}`); }
  catch (e) { failed++; failures.push(`${group} › ${name}: ${e.message}`); console.log(`  ✘ ${name}\n      → ${e.message}`); }
}
function ok(cond, msg) { if (!cond) throw new Error(msg); }
function eq(a, b, msg) { if (a !== b) throw new Error(`${msg}: mong ${JSON.stringify(b)}, nhận ${JSON.stringify(a)}`); }

async function http(path, { method, body, token, cookie, redirect = "manual" } = {}) {
  const res = await fetch(BASE + path, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect,
  });
  const text = await res.text();
  let data = null; try { data = JSON.parse(text); } catch { /* HTML */ }
  return { status: res.status, data, text, location: res.headers.get("location") };
}
const api = {
  create: (cookie, scenarioId, title) => http("/api/rooms", { cookie, body: { scenarioId, title } }),
  list: (cookie) => http("/api/rooms", { cookie }),
  info: (code) => http(`/api/rooms/${code}`),
  hub: (code, cookie) => http(`/api/rooms/${code}/hub`, { cookie }),
  join: (code, seat, name, token) => http(`/api/rooms/${code}/join`, { body: { seat, name, token } }),
  view: (code, who, since) => http(`/api/rooms/${code}/view${since != null ? `?since=${since}` : ""}`, who),
  act: (code, who, name, args = {}) => http(`/api/rooms/${code}/action`, { ...who, body: { name, args } }),
  pub: (code, name, args) => http(`/api/rooms/${code}/public`, { body: { name, args } }),
  del: (code, cookie) => http(`/api/rooms/${code}`, { method: "DELETE", cookie }),
};

/** Đăng nhập như trình duyệt: trả về chuỗi Cookie do @supabase/ssr tạo. */
async function login(email, password) {
  const jar = new Map();
  const sb = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL, ANON, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => list.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
  });
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
}

const tag = randomBytes(3).toString("hex");
const users = [];
async function makeUser(label, role, active = true) {
  const email = `e2e-${label}-${tag}@muvie.test`, password = `E2e-${randomBytes(8).toString("hex")}`;
  // Idempotent khi mạng chập chờn: nếu phản hồi bị mất mà tài khoản đã được tạo thì dùng lại, không để lại tài khoản mồ côi.
  let id = null;
  for (let attempt = 0; attempt < 5 && !id; attempt++) {
    try {
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (data?.user) id = data.user.id; else if (error && attempt === 4) throw error;
    } catch (e) { if (attempt === 4) throw e; }
    if (!id) {
      await new Promise((r) => setTimeout(r, 1200));
      try { id = (await admin.auth.admin.listUsers({ perPage: 200 })).data?.users.find((u) => u.email === email)?.id ?? null; } catch { /* thử lại */ }
    }
  }
  if (!id) throw new Error("không tạo được tài khoản tạm");
  users.push(id);
  const p = await admin.from("profiles").upsert({ id, display_name: `E2E ${label}`, role, active });
  if (p.error) throw p.error;
  return { id, email, password, cookie: await login(email, password) };
}
const created = new Set();
async function room(cookie, scenarioId, title) {
  const r = await api.create(cookie, scenarioId, title);
  if (r.status !== 200) throw new Error(`tạo phòng ${scenarioId}: ${r.status} ${r.text}`);
  created.add(r.data.code);
  return r.data.code;
}
const P = (token) => ({ token });
const D = (cookie) => ({ cookie });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ chạy
console.log(`E2E trên ${BASE}`);
const h = await http("/api/health").catch(() => null);
if (!h || h.status !== 200) { console.error("Server chưa chạy hoặc DB chưa sẵn sàng (GET /api/health)."); process.exit(1); }

let A, B, ADM, OFF;
try {
  section("Chuẩn bị tài khoản");
  await t("tạo 2 DM, 1 admin, 1 DM bị khóa và đăng nhập", async () => {
    [A, B, ADM, OFF] = await Promise.all([makeUser("a", "dm"), makeUser("b", "dm"), makeUser("admin", "admin"), makeUser("off", "dm", false)]);
  });

  // ================================================================
  section("1. Trang công khai & bảo vệ khu DM");
  await t("trang chủ hiện 3 kịch bản", async () => {
    const r = await http("/");
    eq(r.status, 200, "status");
    for (const s of ["Mười Năm Tựa Một Bó Hoa", "Gánh Hát Ô Hợp", "Mối Tình Thiên Niên Kỷ"]) ok(r.text.includes(s), `thiếu ${s}`);
  });
  await t("/dm chưa đăng nhập → chuyển về /dm/login?next=/dm", async () => {
    const r = await http("/dm");
    eq(r.status, 307, "status"); ok(r.location?.includes("/dm/login?next=%2Fdm"), r.location);
  });
  await t("/g/<kb>/<mã>/dm chưa đăng nhập → về đăng nhập", async () => {
    const r = await http("/g/bouquet/12345678/dm");
    eq(r.status, 307, "status"); ok(r.location?.includes("/dm/login"), r.location);
  });
  await t("tạo phòng khi chưa đăng nhập → 401 DM_REQUIRED", async () => {
    const r = await api.create(null, "bouquet");
    eq(r.status, 401, "status"); eq(r.data.code, "DM_REQUIRED", "code");
  });
  await t("DM bị khóa (active=false) không tạo được phòng", async () => {
    eq((await api.create(OFF.cookie, "bouquet")).status, 401, "status");
  });
  await t("DM bị khóa vào /dm thấy thông báo chưa được cấp quyền", async () => {
    const r = await http("/dm", { cookie: OFF.cookie });
    eq(r.status, 200, "status"); ok(r.text.includes("chưa được cấp quyền DM"), "thiếu thông báo");
  });
  await t("mã phòng sai định dạng → 400, không tồn tại → 404", async () => {
    eq((await api.info("abc")).status, 400, "abc");
    eq((await api.info("00000000")).status, 404, "00000000");
  });

  // ================================================================
  section("2. DM: đăng nhập, tạo phòng, danh sách");
  let BQ, GH, MT;
  await t("trang /dm/login hiển thị", async () => eq((await http("/dm/login")).status, 200, "status"));
  await t("tạo phòng cho cả 3 kịch bản (kèm tên buổi chơi)", async () => {
    BQ = await room(A.cookie, "bouquet", "Bó hoa thứ Bảy");
    GH = await room(A.cookie, "ganhhatohop");
    MT = await room(A.cookie, "moitinh");
    ok([BQ, GH, MT].every((c) => /^\d{8}$/.test(c)), "mã phải 8 số");
  });
  await t("kịch bản không tồn tại → 404", async () => eq((await api.create(A.cookie, "khong-co")).status, 404, "status"));
  await t("danh sách phòng của DM A có 3 phòng, đều 'lobby', đúng tên", async () => {
    const r = await api.list(A.cookie);
    const mine = r.data.rooms.filter((x) => created.has(x.code));
    eq(mine.length, 3, "số phòng");
    ok(mine.every((x) => x.status === "lobby"), "status");
    eq(mine.find((x) => x.code === BQ).title, "Bó hoa thứ Bảy", "title");
  });
  await t("DM B không thấy phòng của A; admin thấy", async () => {
    const b = await api.list(B.cookie), ad = await api.list(ADM.cookie);
    ok(!b.data.rooms.some((x) => x.code === BQ), "B thấy phòng của A");
    ok(ad.data.rooms.some((x) => x.code === BQ), "admin không thấy");
  });
  await t("trang /dm (server render) liệt kê phòng vừa tạo", async () => {
    const r = await http("/dm", { cookie: A.cookie });
    eq(r.status, 200, "status"); ok(r.text.includes(BQ), "thiếu mã phòng");
  });
  await t("trang quản lý /dm/rooms/<mã> mở được", async () => eq((await http(`/dm/rooms/${BQ}`, { cookie: A.cookie })).status, 200, "status"));
  await t("hub: chủ phòng 200, DM khác 403, admin 200", async () => {
    eq((await api.hub(BQ, A.cookie)).status, 200, "A");
    eq((await api.hub(BQ, B.cookie)).status, 403, "B");
    eq((await api.hub(BQ, ADM.cookie)).status, 200, "admin");
  });
  await t("DM khác không xem / điều khiển / xóa được phòng", async () => {
    eq((await api.view(BQ, D(B.cookie))).status, 403, "view");
    eq((await api.act(BQ, D(B.cookie), "room.end")).status, 403, "end");
    eq((await api.del(BQ, B.cookie)).status, 403, "delete");
  });
  await t("đăng nhập lại (máy khác) vẫn thấy đủ phòng", async () => {
    const again = await login(A.email, A.password);
    const r = await api.list(again);
    eq(r.data.rooms.filter((x) => created.has(x.code)).length, 3, "số phòng");
  });

  // ================================================================
  section("3. Người chơi: vào phòng, văng ra, đổi máy, giải phóng (Bó Hoa)");
  let seats, s0, s1, T1, T2, T3;
  await t("thông tin công khai: 6 vai trống, có avatar", async () => {
    const r = await api.info(BQ);
    seats = r.data.seats.map((s) => s.id); [s0, s1] = seats;
    eq(seats.length, 6, "số vai"); ok(r.data.seats.every((s) => !s.taken && s.avatar), "trạng thái vai");
  });
  await t("tên rỗng → 400; vai không tồn tại → 400", async () => {
    eq((await api.join(BQ, s0, "  ")).status, 400, "tên rỗng");
    eq((await api.join(BQ, "khong-co", "An")).status, 400, "vai sai");
  });
  await t("nhận vai → được token; xem phòng với đúng vai", async () => {
    const r = await api.join(BQ, s0, "An");
    eq(r.status, 200, "join"); T1 = r.data.token; ok(T1.length > 20, "token");
    const v = await api.view(BQ, P(T1));
    eq(v.data.viewer.seat, s0, "viewer"); eq(v.data.view.who, s0, "engine who");
  });
  await t("server không lưu token gốc (chỉ sha256)", async () => {
    const { data } = await admin.from("room_seats").select("token_hash").eq("seat", s0);
    ok(data.every((x) => x.token_hash !== T1 && /^[0-9a-f]{64}$/.test(x.token_hash)), "token lưu thô");
  });
  await t("?since=<version hiện tại> → unchanged (không tải lại)", async () => {
    const v = await api.view(BQ, P(T1));
    const u = await api.view(BQ, P(T1), v.data.version);
    eq(u.data.unchanged, true, "unchanged");
  });
  await t("vào lại trên cùng máy (đóng tab, mở lại) → giữ nguyên token", async () => {
    const r = await api.join(BQ, s0, "An", T1);
    eq(r.status, 200, "status"); eq(r.data.token, T1, "token");
  });
  await t("máy đang giữ vai A không nhận thêm vai B", async () => {
    const r = await api.join(BQ, s1, "An", T1);
    eq(r.status, 409, "status");
  });
  await t("máy khác chọn vai đang online → 409 SEAT_BUSY", async () => {
    const r = await api.join(BQ, s0, "Kẻ lạ");
    eq(r.status, 409, "status"); eq(r.data.code, "SEAT_BUSY", "code");
  });
  await t("hub thấy người chơi online", async () => {
    const r = await api.hub(BQ, A.cookie);
    const s = r.data.seats.find((x) => x.id === s0);
    ok(s.online && s.playerName === "An", JSON.stringify(s));
  });
  await t("đổi máy khi máy cũ đã offline (>45s) → máy mới vào được, máy cũ mất vai", async () => {
    const { data: rm } = await admin.from("rooms").select("id").eq("code", BQ).single();
    await admin.from("room_seats").update({ last_seen: new Date(Date.now() - 120_000).toISOString() }).eq("room_id", rm.id).eq("seat", s0);
    const r = await api.join(BQ, s0, "An (điện thoại mới)");
    eq(r.status, 200, "join"); T2 = r.data.token; ok(T2 !== T1, "token phải mới");
    const old = await api.view(BQ, P(T1));
    eq(old.status, 401, "máy cũ"); eq(old.data.code, "SEAT_LOST", "code");
  });
  await t("DM 'Giải phóng' → máy đang giữ vai bị đăng xuất (SEAT_LOST)", async () => {
    eq((await api.act(BQ, D(A.cookie), "room.release", { seat: s0 })).status, 200, "release");
    const v = await api.view(BQ, P(T2));
    eq(v.status, 401, "status"); eq(v.data.code, "SEAT_LOST", "code");
    const hub = await api.hub(BQ, A.cookie);
    const s = hub.data.seats.find((x) => x.id === s0);
    ok(s.taken && !s.claimed, "vai phải 'đã giải phóng'");
  });
  await t("sau giải phóng: chọn lại đúng vai → vào ngay, giữ tiến trình", async () => {
    const r = await api.join(BQ, s0, "An");
    eq(r.status, 200, "status"); T3 = r.data.token;
    eq((await api.view(BQ, P(T3))).data.viewer.seat, s0, "seat");
  });
  await t("token giả → 401", async () => eq((await api.view(BQ, P("token-gia"))).status, 401, "status"));
  await t("người chơi không dùng được thao tác của DM", async () => {
    eq((await api.act(BQ, P(T3), "room.end")).status, 403, "room.end");
    eq((await api.act(BQ, P(T3), "room.release", { seat: s0 })).status, 403, "room.release");
    eq((await api.act(BQ, P(T3), "stage", { stage: 1 })).status, 403, "stage");
  });
  await t("DM 'Gỡ' người chơi (trước khi khai máy) → vai trống lại", async () => {
    const j = await api.join(BQ, s1, "Bình");
    eq(j.status, 200, "join");
    eq((await api.act(BQ, D(A.cookie), "room.remove", { seat: s1 })).status, 200, "remove");
    const info = await api.info(BQ);
    eq(info.data.seats.find((x) => x.id === s1).taken, false, "vai phải trống");
    eq((await api.view(BQ, P(j.data.token))).status, 401, "người bị gỡ mất quyền");
  });

  // ================================================================
  section("4. Chơi: Bó Hoa");
  const bq = {};
  await t("đủ 6 người → DM mở mốc 1 → phòng chuyển 'playing'", async () => {
    bq[s0] = T3;
    for (const s of seats.slice(1)) bq[s] = (await api.join(BQ, s, `Người ${s}`)).data.token;
    const r = await api.act(BQ, D(A.cookie), "stage", { stage: 1 });
    eq(r.status, 200, r.text); eq(r.data.status, "playing", "status");
    eq((await api.view(BQ, P(bq[s1]))).data.view.stage, 1, "người chơi thấy mốc 1");
  });
  await t("mở nhảy cóc mốc 3 → bị từ chối", async () => eq((await api.act(BQ, D(A.cookie), "stage", { stage: 3 })).status, 409, "status"));
  await t("sau khai máy không cho 'Gỡ' (bảo toàn lựa chọn)", async () => eq((await api.act(BQ, D(A.cookie), "room.remove", { seat: s1 })).status, 409, "status"));
  await t("người chơi chỉ thấy dữ liệu của mình (không có nhật ký DM)", async () => {
    const v = await api.view(BQ, P(bq[s1]));
    eq(v.data.view.log.length, 0, "log");
    const d = await api.view(BQ, D(A.cookie));
    ok(d.data.view.log.length > 0, "DM phải thấy log");
  });

  // ================================================================
  section("5. Chơi: Gánh Hát Ô Hợp");
  const gh = {};
  await t("2 người nhận vai; DM mở màn 'fans' → bảng tin có bài", async () => {
    gh.truong = (await api.join(GH, "truong", "Trương")).data.token;
    gh.baobao = (await api.join(GH, "baobao", "Bảo")).data.token;
    const r = await api.act(GH, D(A.cookie), "open_stage", { stage: "fans" });
    eq(r.status, 200, r.text);
    const v = await api.view(GH, P(gh.truong));
    ok(v.data.view.feed.length > 0, "feed rỗng"); eq(v.data.view.me, "truong", "me");
  });
  await t("người chơi like bài, DM cộng fan", async () => {
    const v = await api.view(GH, P(gh.baobao));
    eq((await api.act(GH, P(gh.baobao), "like", { postId: v.data.view.feed[0].id })).status, 200, "like");
    eq((await api.act(GH, D(A.cookie), "fan_adjust", { charId: "truong", delta: 100, reason: "E2E" })).status, 200, "fan_adjust");
  });
  await t("bạn bè trợ lực qua link công khai (không đăng nhập)", async () => {
    const r = await api.pub(GH, "help", { charId: "truong", helper: `e2e-${tag}` });
    eq(r.status, 200, r.text); eq(r.data.result.count, 1, "count");
    const again = await api.pub(GH, "help", { charId: "truong", helper: `e2e-${tag}` });
    ok(again.status !== 200 || again.data.result.count === 1, "một người trợ lực 2 lần");
  });
  await t("Gánh hát không cho 'Gỡ' (chỉ Giải phóng)", async () => eq((await api.act(GH, D(A.cookie), "room.remove", { seat: "baobao" })).status, 409, "status"));
  await t("trang HTML của DM có phiên MUVIE + Realtime; trang trợ lực mở được", async () => {
    const r = await http(`/g/ganhhatohop/${GH}/dm`, { cookie: A.cookie });
    eq(r.status, 200, "dm"); ok(r.text.includes("window.MUVIE") && r.text.includes('<base href="/g/ganhhatohop/">') && r.text.includes("supabase-anon-key"), "thiếu boot");
    ok(!r.text.includes(process.env.SUPABASE_SERVICE_ROLE_KEY), "LỘ service key!");
    eq((await http(`/g/ganhhatohop/${GH}/play`)).status, 200, "play");
    eq((await http(`/g/ganhhatohop/${GH}/help?c=truong`)).status, 200, "help");
  });

  // ================================================================
  section("6. Chơi: Mối Tình Thiên Niên Kỷ");
  const mt = {};
  await t("đủ 6 người → chat VẪN đóng; DM bấm mở thì chat mở", async () => {
    for (const s of ["1", "2", "3", "4", "5", "6"]) mt[s] = (await api.join(MT, s, `P${s}`)).data.token;
    let v = await api.view(MT, P(mt["1"]));
    eq(v.data.view.room.stage.chat, false, "chat không tự mở");
    eq((await api.act(MT, D(A.cookie), "update_room", { patch: { stage: { chat: true } } })).status, 200, "DM mở chat");
    v = await api.view(MT, P(mt["1"]));
    eq(v.data.view.room.stage.chat, true, "chat");
  });
  await t("người chơi lưu tiến độ; người khác không xem được tiến độ đó", async () => {
    eq((await api.act(MT, P(mt["1"]), "save_progress", { patch: { note_a: 4 } })).status, 200, "save");
    const me = await api.view(MT, P(mt["1"]));
    eq(me.data.view.players.find((p) => p.slot === 1).progress.note_a, 4, "của mình");
    const other = await api.view(MT, P(mt["2"]));
    const p1 = other.data.view.players.find((p) => p.slot === 1);
    ok(!p1.progress || p1.progress.note_a === undefined, "lộ tiến độ người khác");
  });
  await t("chấm đáp án sai → ok=false (đáp án không gửi về trình duyệt)", async () => {
    const r = await api.act(MT, P(mt["1"]), "check", { kind: "l1", slot: 1, answer: "sai bét" });
    eq(r.status, 200, "status"); eq(r.data.result.ok, false, "ok");
  });
  await t("DM thấy tiến độ cả 6 người, mở giao diện, đặt tiến độ", async () => {
    const d = await api.view(MT, D(A.cookie));
    eq(d.data.view.players.find((p) => p.slot === 1).progress.note_a, 4, "DM xem");
    const stage = { ...d.data.view.room.stage, i1: true };
    eq((await api.act(MT, D(A.cookie), "update_room", { patch: { stage, script_step: 5 } })).status, 200, "update_room");
    eq((await api.act(MT, D(A.cookie), "set_progress", { slot: 2, progress: { name_ok: true } })).status, 200, "set_progress");
    const v = await api.view(MT, P(mt["2"]));
    eq(v.data.view.room.stage.i1, true, "i1"); eq(v.data.view.players.find((p) => p.slot === 2).progress.name_ok, true, "name_ok");
  });
  await t("người chơi không gọi được update_room", async () => eq((await api.act(MT, P(mt["1"]), "update_room", { patch: { script_step: 1 } })).status, 403, "status"));
  await t("ghi đồng thời 12 thao tác → không mất cái nào (khóa lạc quan + thử lại)", async () => {
    const v0 = (await api.view(MT, D(A.cookie))).data.version;
    const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => api.act(MT, P(mt[String((i % 6) + 1)]), "save_progress", { patch: { [`k${i}`]: i } })));
    ok(rs.every((r) => r.status === 200), rs.map((r) => r.status).join(","));
    const v1 = await api.view(MT, D(A.cookie));
    eq(v1.data.version, v0 + 12, "version");
    eq(v1.data.view.players.find((p) => p.slot === 1).progress.k6, 6, "dữ liệu k6");
  });

  // ================================================================
  section("7. Realtime");
  await t("đổi phòng → client (khóa anon) nhận tín hiệu room_signals", async () => {
    const roomId = (await api.view(MT, D(A.cookie))).data.roomId;
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, ANON, { auth: { persistSession: false } });
    let got = null;
    const ready = new Promise((res, rej) => {
      sb.channel(`e2e-${tag}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "room_signals", filter: `room_id=eq.${roomId}` }, (p) => { got = p.new; })
        .subscribe((s) => { if (s === "SUBSCRIBED") res(); }); // CHANNEL_ERROR thoáng qua: client tự nối lại, nên chỉ chờ SUBSCRIBED
    setTimeout(() => rej(new Error("không SUBSCRIBED sau 15s")), 15_000);
    });
    await ready;
    await sleep(3000); // SUBSCRIBED có thể đến trước khi Realtime đăng ký xong
    const r = await api.act(MT, D(A.cookie), "update_room", { patch: { script_step: 6 } });
    for (let i = 0; i < 80 && !got; i++) await sleep(250); // Realtime của Supabase có lúc trễ 5s+
    await sb.removeAllChannels();
    ok(got, "không nhận được tín hiệu trong 20s");
    eq(got.version, r.data.version, "version trong tín hiệu");
    ok(Object.keys(got).every((k) => ["room_id", "version", "updated_at"].includes(k)), "tín hiệu chứa dữ liệu thừa");
  });
  await t("khóa anon không đọc được bảng rooms / room_seats", async () => {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, ANON, { auth: { persistSession: false } });
    eq((await sb.from("rooms").select("id")).data?.length ?? 0, 0, "rooms");
    eq((await sb.from("room_seats").select("seat")).data?.length ?? 0, 0, "room_seats");
  });

  // ================================================================
  section("8. Trang game & liên kết");
  await t("trang chơi / dẫn truyện của 3 kịch bản mở được", async () => {
    for (const [s, c] of [["bouquet", BQ], ["moitinh", MT]]) {
      eq((await http(`/g/${s}/${c}/play`)).status, 200, `${s} play`);
      eq((await http(`/g/${s}/${c}/dm`, { cookie: A.cookie })).status, 200, `${s} dm`);
    }
    eq((await http(`/join/${BQ}`)).status, 200, "join");
  });
  await t("mở nhầm kịch bản → tự chuyển đúng trang", async () => {
    const r = await http(`/g/ganhhatohop/${BQ}/play`);
    eq(r.status, 307, "status"); ok(r.location?.endsWith(`/g/bouquet/${BQ}/play`), r.location);
  });
  await t("QR in sẵn: /p/3 (Mối Tình), /g/ganhhatohop/q, trang in QR", async () => {
    for (const u of ["/p/3", "/g/ganhhatohop/q?c=truong", "/g/ganhhatohop/q?ad=QC01", "/g/ganhhatohop/print", "/g/ganhhatohop/content.json"]) eq((await http(u)).status, 200, u);
  });

  // ================================================================
  section("9. Kết thúc & lưu phòng");
  await t("DM kết thúc phòng → 'ended', có thời điểm kết thúc", async () => {
    const r = await api.act(GH, D(A.cookie), "room.end");
    eq(r.status, 200, "status"); eq(r.data.status, "ended", "status");
    const hub = await api.hub(GH, A.cookie);
    ok(hub.data.endedAt, "endedAt");
  });
  await t("phòng đã kết thúc vẫn nằm trong danh sách (tab Đã lưu)", async () => {
    const r = await api.list(A.cookie);
    eq(r.data.rooms.find((x) => x.code === GH)?.status, "ended", "status");
  });
  await t("phòng kết thúc: không nhận người mới; người cũ vẫn xem lại được", async () => {
    eq((await api.join(GH, "antoan", "Muộn")).status, 409, "join mới");
    const v = await api.view(GH, P(gh.truong));
    eq(v.status, 200, "xem lại"); eq(v.data.status, "ended", "status");
  });
  await t("người cũ vào lại phòng đã kết thúc bằng đúng vai", async () => {
    eq((await api.act(GH, D(A.cookie), "room.release", { seat: "baobao" })).status, 200, "release");
    eq((await api.join(GH, "baobao", "Bảo")).status, 200, "rejoin");
  });
  await t("Mối Tình: DM đóng rồi mở lại phòng (closed_at) → status đổi theo", async () => {
    let r = await api.act(MT, D(A.cookie), "update_room", { patch: { closed_at: new Date().toISOString() } });
    eq(r.data.status, "ended", "đóng");
    r = await api.act(MT, D(A.cookie), "update_room", { patch: { closed_at: null } });
    eq(r.data.status, "playing", "mở lại");
  });

  // ================================================================
  section("10. Xóa phòng");
  await t("DM xóa phòng → mọi thứ biến mất (phòng, vai, tín hiệu)", async () => {
    const roomId = (await api.hub(BQ, A.cookie)).data.roomId;
    eq((await api.del(BQ, A.cookie)).status, 200, "delete");
    created.delete(BQ);
    eq((await api.info(BQ)).status, 404, "info");
    eq((await api.view(BQ, P(T3))).status, 404, "người chơi");
    eq((await admin.from("room_seats").select("seat").eq("room_id", roomId)).data.length, 0, "room_seats");
    eq((await admin.from("room_signals").select("version").eq("room_id", roomId)).data.length, 0, "room_signals");
  });
  await t("admin xóa được phòng của DM khác", async () => {
    eq((await api.del(GH, ADM.cookie)).status, 200, "delete");
    created.delete(GH);
  });
} finally {
  section("Dọn dẹp");
  for (const code of created) await http(`/api/rooms/${code}`, { method: "DELETE", cookie: A?.cookie });
  for (const id of users) await admin.auth.admin.deleteUser(id);
  console.log(`  đã xóa ${created.size} phòng còn lại và ${users.length} tài khoản tạm`);
}

console.log(`\n${failed ? "✘" : "✔"} ${passed} đạt, ${failed} lỗi`);
if (failed) { console.log(failures.map((f) => "  - " + f).join("\n")); process.exit(1); }
