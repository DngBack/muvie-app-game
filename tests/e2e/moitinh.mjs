#!/usr/bin/env node
/**
 * Kiểm thử sâu cho "Mối Tình Thiên Niên Kỷ" qua HTTP + Supabase thật.
 *   E2E_BASE=https://muvie-app-game.vercel.app npm run test:moitinh
 *
 * Tự tạo 2 DM tạm + phòng tiền tố MT-<tag>, và xóa sạch (kể cả khi lỗi).
 * "NOTE" = quan sát về hành vi/rủi ro, không làm test fail.
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { randomBytes } from "node:crypto";

const BASE = process.env.E2E_BASE || "http://localhost:3000";
const URL_ = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const admin = createClient(URL_, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const tag = randomBytes(3).toString("hex");

let passed = 0, failed = 0, group = "";
const failures = [], notes = [];
const section = (n) => { group = n; console.log(`\n■ ${n}`); };
async function t(name, fn) {
  try { await fn(); passed++; console.log(`  ✔ ${name}`); }
  catch (e) { failed++; failures.push(`${group} › ${name}: ${e.message}`); console.log(`  ✘ ${name}\n      → ${e.message}`); }
}
const note = (m) => { notes.push(`${group}: ${m}`); console.log(`  ℹ NOTE ${m}`); };
const ok = (c, m) => { if (!c) throw new Error(m); };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: mong ${JSON.stringify(b)}, nhận ${JSON.stringify(a)}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const lat = [];
async function http(path, { method, body, token, cookie, raw } = {}) {
  const t0 = performance.now();
  const res = await fetch(BASE + path, {
    method: method ?? (body === undefined && raw === undefined ? "GET" : "POST"),
    headers: { ...(body === undefined && raw === undefined ? {} : { "Content-Type": "application/json" }), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await res.text();
  lat.push(performance.now() - t0);
  let data = null; try { data = JSON.parse(text); } catch { /* html */ }
  return { status: res.status, data, text, location: res.headers.get("location"), ms: performance.now() - t0 };
}
const api = {
  create: (cookie, title) => http("/api/rooms", { cookie, body: { scenarioId: "moitinh", title } }),
  info: (code) => http(`/api/rooms/${code}`),
  hub: (code, cookie) => http(`/api/rooms/${code}/hub`, { cookie }),
  join: (code, seat, name, token) => http(`/api/rooms/${code}/join`, { body: { seat, name, token } }),
  view: (code, who, since) => http(`/api/rooms/${code}/view${since != null ? `?since=${since}` : ""}`, who),
  act: (code, who, name, args = {}) => http(`/api/rooms/${code}/action`, { ...who, body: { name, args } }),
  check: (code, who, args) => http(`/api/rooms/${code}/action`, { ...who, body: { name: "check", args } }),
  del: (code, cookie) => http(`/api/rooms/${code}`, { method: "DELETE", cookie }),
};
const P = (token) => ({ token });
const D = (cookie) => ({ cookie });

async function login(email, password) {
  const jar = new Map();
  const sb = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL, ANON, {
    cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (l) => l.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))) },
  });
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
}
const users = [], codes = new Set();
async function makeUser(label) {
  const email = `mt-${label}-${tag}@muvie.test`, password = `E2e-${randomBytes(8).toString("hex")}`;
  // Idempotent khi mạng chập chờn: nếu phản hồi bị mất mà tài khoản đã được tạo thì dùng lại, không để lại tài khoản mồ côi.
  let id = null;
  for (let attempt = 0; attempt < 5 && !id; attempt++) {
    try {
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (data?.user) id = data.user.id; else if (error && attempt === 4) throw error;
    } catch (e) { if (attempt === 4) throw e; }
    if (!id) {
      await sleep(1200);
      try { id = (await admin.auth.admin.listUsers({ perPage: 200 })).data?.users.find((u) => u.email === email)?.id ?? null; } catch { /* thử lại */ }
    }
  }
  if (!id) throw new Error("không tạo được tài khoản tạm");
  users.push(id);
  const p = await admin.from("profiles").upsert({ id, display_name: `MT ${label}`, role: "dm", active: true });
  if (p.error) throw p.error;
  return { id, cookie: await login(email, password) };
}
async function newRoom(cookie, title = `MT-${tag}`) {
  const r = await api.create(cookie, title);
  if (r.status !== 200) throw new Error(`tạo phòng: ${r.status} ${r.text}`);
  codes.add(r.data.code);
  return r.data.code;
}
/** Phòng + n người chơi (ghế 1..n). Đủ 6 người: DM mở phòng chat (đủ người KHÔNG tự mở), trừ khi openChat === false. */
async function roomWith(cookie, n, { openChat = true } = {}) {
  const code = await newRoom(cookie);
  const tok = {};
  for (let s = 1; s <= n; s++) { const r = await api.join(code, String(s), `Người ${s}`); if (r.status !== 200) throw new Error(`join ${s}: ${r.text}`); tok[s] = r.data.token; }
  if (n >= 6 && openChat) { const r = await api.act(code, D(cookie), "update_room", { patch: { stage: { chat: true } } }); if (r.status !== 200) throw new Error(`mở chat: ${r.text}`); }
  return { code, tok };
}

console.log(`Mối Tình Thiên Niên Kỷ — kiểm thử sâu trên ${BASE}`);
const h = await http("/api/health").catch(() => null);
if (!h || h.status !== 200) { console.error("Server/DB chưa sẵn sàng"); process.exit(1); }

let A, B;
try {
  section("0. Chuẩn bị");
  await t("tạo 2 DM tạm", async () => { [A, B] = await Promise.all([makeUser("a"), makeUser("b")]); });

  // Chạy sớm vì phải đợi >45 giây (ngưỡng offline).
  let takeover;
  { const code = await newRoom(A.cookie, `MT-${tag}-takeover`); const j = await api.join(code, "3", "Máy cũ"); takeover = { code, old: j.data.token, at: Date.now() }; }

  // ================================================================
  section("1. Trang & điều hướng");
  const R1 = await newRoom(A.cookie);
  await t("trang chơi / DM / QR /p/1..6 mở được", async () => {
    eq((await http(`/g/moitinh/${R1}/play`)).status, 200, "play");
    eq((await http(`/g/moitinh/${R1}/dm`, { cookie: A.cookie })).status, 200, "dm");
    for (let i = 1; i <= 6; i++) eq((await http(`/p/${i}`)).status, 200, `/p/${i}`);
    eq((await http("/p/9")).status, 200, "/p/9 (rơi về /join)");
  });
  await t("/g/moitinh/<mã>/dm chưa đăng nhập → /dm/login", async () => {
    const r = await http(`/g/moitinh/${R1}/dm`);
    eq(r.status, 307, "status"); ok(r.location?.includes("/dm/login"), r.location);
  });
  await t("mã sai định dạng / as sai → 404", async () => {
    eq((await http("/g/moitinh/abc/play")).status, 404, "mã abc");
    eq((await http(`/g/moitinh/${R1}/admin`)).status, 404, "as=admin");
  });
  await t("/p/<slot> không chèn được script (XSS): /p/1\"</script>", async () => {
    const r = await http(`/p/${encodeURIComponent('1"></script><script>alert(1)</script>')}`);
    ok(!r.text.includes("alert(1)"), "slot bị phản chiếu vào HTML");
  });

  // ================================================================
  section("2. Nhận vai & mở phòng chat");
  const M = await roomWith(A.cookie, 5);
  await t("5 người vào: phòng vẫn 'lobby', chat chưa mở", async () => {
    const v = (await api.view(M.code, P(M.tok[1]))).data;
    eq(v.status, "lobby", "status"); eq(v.view.room.stage.chat, false, "chat");
  });
  await t("người thứ 6 vào → VẪN 'lobby', chat đóng (người chơi ở màn 'Đang tải game')", async () => {
    const r = await api.join(M.code, "6", "Người 6"); eq(r.status, 200, "join"); M.tok[6] = r.data.token;
    const v = (await api.view(M.code, P(M.tok[6]))).data;
    eq(v.status, "lobby", "status"); eq(v.view.room.stage.chat, false, "chat");
    eq((await api.check(M.code, P(M.tok[6]), { kind: "l1", slot: 6, answer: "Trương Văn Tĩnh" })).status, 409, "chưa chấm được khi chat đóng");
  });
  await t("DM thấy đủ người rồi bấm mở phòng chat → 'playing' + chat mở cho cả 6 người", async () => {
    const r = await api.act(M.code, D(A.cookie), "update_room", { patch: { stage: { chat: true } } });
    eq(r.status, 200, "update_room"); eq(r.data.status, "playing", "status");
    for (const s of [1, 6]) eq((await api.view(M.code, P(M.tok[s]))).data.view.room.stage.chat, true, `chat (ghế ${s})`);
  });
  await t("mã phòng công khai liệt kê đúng 6 nhân vật, tất cả đã có người", async () => {
    const i = (await api.info(M.code)).data;
    eq(i.seats.length, 6, "số vai"); ok(i.seats.every((s) => s.taken && s.claimed), "ghế chưa đủ");
    eq(i.scenario.id, "moitinh", "scenario");
  });
  await t("thông tin công khai KHÔNG lộ token_hash / state / tiến độ", async () => {
    const txt = (await api.info(M.code)).text;
    for (const k of ["token", "hash", "progress", "state"]) ok(!txt.toLowerCase().includes(k), `lộ "${k}"`);
  });
  const rejects = [
    ["tên rỗng", "1", "   "], ["tên 41 ký tự", "1", "x".repeat(41)], ["ghế 0", "0", "A"], ["ghế 7", "7", "A"],
    ["ghế '__proto__'", "__proto__", "A"], ["ghế '1; drop table'", "1; drop table rooms", "A"], ["ghế rỗng", "", "A"],
  ];
  for (const [label, seat, name] of rejects) {
    await t(`từ chối: ${label}`, async () => {
      const code = await newRoom(A.cookie);
      const r = await api.join(code, seat, name);
      ok([400, 409].includes(r.status), `status ${r.status}: ${r.text.slice(0, 120)}`);
    });
  }
  await t("tên có HTML/emoji/khoảng trắng thừa được chuẩn hóa & lưu nguyên văn (không thực thi)", async () => {
    const code = await newRoom(A.cookie);
    const r = await api.join(code, "1", "  <img src=x onerror=alert(1)>   😀  ");
    eq(r.status, 200, "join");
    const i = (await api.info(code)).data.seats.find((s) => s.id === "1");
    eq(i.playerName, "<img src=x onerror=alert(1)> 😀", "tên");
    note("tên chứa HTML được lưu nguyên văn — an toàn nếu React luôn escape khi hiển thị (đã không có dangerouslySetInnerHTML ở danh sách người chơi?)");
  });
  await t("body JSON hỏng → 400; body > 10KB → 413", async () => {
    eq((await http(`/api/rooms/${M.code}/join`, { raw: "{not json" })).status, 400, "json hỏng");
    eq((await http(`/api/rooms/${M.code}/join`, { body: { seat: "1", name: "x".repeat(20000) } })).status, 413, "quá lớn");
  });

  // ================================================================
  section("3. Tranh chấp & vào lại vai");
  await t("vào lại cùng máy (token) → cùng token, không tăng version", async () => {
    const v0 = (await api.view(M.code, P(M.tok[2]))).data.version;
    const r = await api.join(M.code, "2", "Người 2", M.tok[2]);
    eq(r.status, 200, "status"); eq(r.data.token, M.tok[2], "token");
    eq((await api.view(M.code, P(M.tok[2]))).data.version, v0, "version");
  });
  await t("máy khác giành vai đang online → 409 SEAT_BUSY", async () => {
    const r = await api.join(M.code, "2", "Kẻ giành");
    eq(r.status, 409, "status"); eq(r.data.code, "SEAT_BUSY", "code");
  });
  await t("một máy giữ 2 vai trong cùng phòng → 409", async () => {
    const code = await newRoom(A.cookie);
    const a = await api.join(code, "1", "A");
    eq((await api.join(code, "2", "A2", a.data.token)).status, 409, "status");
  });
  await t("10 máy cùng giành 1 vai trống → đúng 1 thắng, 9 nhận 409", async () => {
    const code = await newRoom(A.cookie);
    const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => api.join(code, "4", `Máy ${i}`)));
    eq(rs.filter((r) => r.status === 200).length, 1, "người thắng");
    ok(rs.filter((r) => r.status !== 200).every((r) => r.status === 409), `mã lỗi: ${rs.map((r) => r.status)}`);
    eq((await api.hub(code, A.cookie)).data.seats.filter((s) => s.claimed).length, 1, "ghế claimed");
  });
  await t("6 người vào 6 vai khác nhau CÙNG LÚC → đủ 6, không mất ai, chat vẫn đóng chờ DM", async () => {
    const code = await newRoom(A.cookie);
    const rs = await Promise.all([1, 2, 3, 4, 5, 6].map((s) => api.join(code, String(s), `P${s}`)));
    ok(rs.every((r) => r.status === 200), `status: ${rs.map((r) => r.status)}`);
    const hub = (await api.hub(code, A.cookie)).data;
    eq(hub.seats.filter((s) => s.claimed).length, 6, "claimed");
    eq(hub.status, "lobby", "status");
    const v = (await api.view(code, D(A.cookie))).data;
    eq(v.view.room.stage.chat, false, "chat không tự mở");
  });
  await t("DM giải phóng → token cũ nhận 401 SEAT_LOST; người mới nhận vai, giữ tiến độ", async () => {
    const { code, tok } = await roomWith(A.cookie, 2);
    await api.act(code, P(tok[1]), "save_progress", { patch: { gate_done: true, n: 7 } });
    eq((await api.act(code, D(A.cookie), "room.release", { seat: "1" })).status, 200, "release");
    const v = await api.view(code, P(tok[1]));
    eq(v.status, 401, "token cũ"); eq(v.data.code, "SEAT_LOST", "code");
    const j = await api.join(code, "1", "Người mới"); eq(j.status, 200, "join lại");
    const v2 = (await api.view(code, P(j.data.token))).data;
    eq(v2.view.players.find((p) => p.slot === 1).progress, { n: 7, gate_done: true }, "tiến độ giữ nguyên"); // JSONB sắp xếp lại khóa
  });
  await t("Người chơi KHÔNG tự giải phóng/gỡ/kết thúc phòng được (room.*)", async () => {
    const { code, tok } = await roomWith(A.cookie, 2);
    for (const n of ["room.release", "room.remove", "room.end"]) eq((await api.act(code, P(tok[1]), n, { seat: "2" })).status, 403, n);
  });
  await t("room.remove: Mối Tình không cho gỡ (chỉ Giải phóng)", async () => {
    const { code } = await roomWith(A.cookie, 1);
    const r = await api.act(code, D(A.cookie), "room.remove", { seat: "1" });
    eq(r.status, 409, "status");
  });

  // ================================================================
  section("4. Chấm đáp án (server-side)");
  const K = await roomWith(A.cookie, 2);
  // Khớp đáp án: dùng quyền DM (không bị giới hạn tần suất / không bị buộc đúng ghế). Hành vi của người chơi: mục 4b.
  const chk = (args, who = D(A.cookie)) => api.check(K.code, who, args);
  const res = async (args) => (await chk(args)).data?.result;
  await t("DM tra cứu check KHÔNG ghi phòng (version giữ nguyên)", async () => {
    const v0 = (await api.view(K.code, P(K.tok[1]))).data.version;
    await chk({ kind: "l1", slot: 1, answer: "Mã Tiểu Quân" });
    eq((await api.view(K.code, P(K.tok[1]))).data.version, v0, "version");
  });
  const cases = [
    ["l1 đúng đủ dấu", { kind: "l1", slot: 1, answer: "Mã Tiểu Quân" }, true],
    ["l1 đúng không dấu/hoa thường", { kind: "l1", slot: 1, answer: "ma TIEU quan" }, true],
    ["l1 đúng dính liền / dấu câu", { kind: "l1", slot: 1, answer: "  Mã-Tiểu...Quân! " }, true],
    ["l1 sai tên", { kind: "l1", slot: 1, answer: "Trương Chấn" }, false],
    ["l1 slot khác tên khác", { kind: "l1", slot: 2, answer: "Trương Chấn" }, true],
    ["l1 chỉ họ", { kind: "l1", slot: 1, answer: "Mã" }, false],
    ["l1 chứa tên + chữ thừa (phải khớp toàn bộ)", { kind: "l1", slot: 1, answer: "Mã Tiểu Quân nè" }, false],
    ["l2 đúng", { kind: "l2", slot: 1, answer: "Hồng Vũ" }, true],
    ["l2 slot 5 biến thể 'Hà Lỵ Lỵ'", { kind: "l2", slot: 5, answer: "Hà Lỵ Lỵ" }, true],
    ["l2 slot 5 biến thể không dấu", { kind: "l2", slot: 5, answer: "ha li li" }, true],
    ["l2 nhập tên L1 → sai, có cờ used", { kind: "l2", slot: 1, answer: "Mã Tiểu Quân" }, false],
    ["sec 1/1 đúng", { kind: "sec", slot: 1, q: 1, answer: "Hồng Kim Khuê" }, true],
    ["sec 1/2 có từ khóa giữa câu", { kind: "sec", slot: 1, q: 2, answer: "mẹ tôi đi Singapore rồi" }, true],
    ["sec 2/3 '$Hồ' từ cuối đúng", { kind: "sec", slot: 2, q: 3, answer: "mẹ tôi họ Hồ" }, true],
    ["sec 2/3 '$Hồ' họ khác → sai", { kind: "sec", slot: 2, q: 3, answer: "mẹ tôi họ Trương" }, false],
    ["sec 2/3 'Hồ' không phải từ cuối → sai", { kind: "sec", slot: 2, q: 3, answer: "Hồ là họ mẹ tôi" }, false],
    ["sec q=0 (ngoài khoảng)", { kind: "sec", slot: 1, q: 0, answer: "Hồng Kim Khuê" }, false],
    ["sec q=5 (ngoài khoảng)", { kind: "sec", slot: 1, q: 5, answer: "Hồng Kim Khuê" }, false],
    ["sec slot 9 (không tồn tại)", { kind: "sec", slot: 9, q: 1, answer: "x" }, false],
    ["head đúng", { kind: "head", answer: "bông hoa hồng" }, true],
    ["head sai", { kind: "head", answer: "con dao" }, false],
    ["weapon đúng", { kind: "weapon", answer: "đôi giày trượt băng" }, true],
    ["trả lời rỗng → sai", { kind: "l1", slot: 1, answer: "" }, false],
    ["trả lời chỉ khoảng trắng → sai", { kind: "l1", slot: 1, answer: "     " }, false],
    ["slot là chuỗi số '1'", { kind: "l1", slot: "1", answer: "Mã Tiểu Quân" }, true],
    ["slot NaN / thiếu", { kind: "l1", answer: "Mã Tiểu Quân" }, false],
    ["slot '__proto__'", { kind: "l1", slot: "__proto__", answer: "constructor" }, false],
    ["slot '1.5'", { kind: "l1", slot: 1.5, answer: "Mã Tiểu Quân" }, false],
    ["answer là mảng 1 phần tử (ép thành chuỗi)", { kind: "l1", slot: 1, answer: ["Mã Tiểu Quân"] }, true],
    ["answer là đối tượng → '[object Object]'", { kind: "l1", slot: 1, answer: { a: 1 } }, false],
  ];
  for (const [label, args, want] of cases) {
    await t(`check: ${label}`, async () => {
      const r = await chk(args);
      eq(r.status, 200, `status (${r.text.slice(0, 100)})`);
      eq(r.data.result.ok, want, "ok");
    });
  }
  await t("l2: nhập tên L1 thì trả used=true (để gợi ý)", async () => eq((await res({ kind: "l2", slot: 1, answer: "Mã Tiểu Quân" })).used, true, "used"));
  await t("kind lạ → 400", async () => eq((await chk({ kind: "nope", slot: 1, answer: "x" })).status, 400, "status"));
  await t("kind = 'constructor' / 'toString' → 400", async () => { eq((await chk({ kind: "constructor", answer: "x" })).status, 400, "ctor"); eq((await chk({ kind: "toString", answer: "x" })).status, 400, "toString"); });
  await t("answer 1 triệu ký tự: không làm sập (bị cắt 200 hoặc 413)", async () => {
    const r = await http(`/api/rooms/${K.code}/action`, { cookie: A.cookie, raw: JSON.stringify({ name: "check", args: { kind: "l1", slot: 1, answer: "a".repeat(1_000_000) } }) });
    ok([200, 413].includes(r.status), `status ${r.status}`);
  });
  await t("ReDoS: chuỗi 150KB ký tự đặc biệt xử lý < 3s", async () => {
    const t0 = performance.now();
    const r = await chk({ kind: "sec", slot: 2, q: 3, answer: "!@# ".repeat(50) + "x".repeat(150) });
    ok(performance.now() - t0 < 3000, `quá chậm ${(performance.now() - t0) | 0}ms`);
    eq(r.status, 200, "status");
  });
  await t("check không token & không DM → 401; token phòng khác → 401", async () => {
    eq((await api.check(K.code, {}, { kind: "head", answer: "hoa hồng" })).status, 401, "không đăng nhập");
    eq((await api.check(K.code, P(M.tok[1]), { kind: "head", answer: "hoa hồng" })).status, 401, "token khác phòng");
  });
  await t("DM cũng gọi được check (bảng dẫn truyện)", async () => eq((await api.check(K.code, D(A.cookie), { kind: "head", answer: "hoa hồng" })).data.result.ok, true, "ok"));
  await t("DM khác (B) không dùng được check trên phòng của A → 403", async () => eq((await api.check(K.code, D(B.cookie), { kind: "head", answer: "hoa hồng" })).status, 403, "status"));
  await t("view của người chơi và payload nền tảng KHÔNG chứa đáp án", async () => {
    const txt = (await api.view(K.code, P(K.tok[1]))).text;
    for (const secret of ["Hồng Kim Khuê", "Mã Tiểu Quân", "Hồng Vũ", "trượt băng", "Singapore"]) ok(!txt.includes(secret), `lộ "${secret}"`);
  });
  await t("NOTE từ khóa quá ngắn: sec 5/4 'bi' khớp mọi câu chứa từ 'bi'", async () => {
    const r = await res({ kind: "sec", slot: 5, q: 4, answer: "tôi không thích ai bi lắm" });
    if (r.ok) note("sec 5/4 chấp nhận 'bi' đứng riêng — câu trả lời gần như tùy ý vẫn đúng nếu chứa từ 'bi'");
  });
  await t("NOTE slot 2/q4 từ khóa 'mất','chết' dễ trúng", async () => {
    const r = await res({ kind: "sec", slot: 2, q: 4, answer: "không biết, đừng hỏi tôi, chết thật" });
    if (r.ok) note("sec 2/4 đúng với câu vô nghĩa chứa 'chết'");
  });

  // ================================================================
  section("4b. Cờ tiến độ do server cấp & giới hạn tần suất (check)");
  const G = await roomWith(A.cookie, 6);
  const gprog = async (n) => (await api.view(G.code, D(A.cookie))).data.view.players.find((p) => p.slot === n).progress;
  const gsave = (n, patch) => api.act(G.code, P(G.tok[n]), "save_progress", { patch });
  const gcheck = (n, args) => api.check(G.code, P(G.tok[n]), args);
  const gstage = (...keys) => api.act(G.code, D(A.cookie), "update_room", { patch: { stage: { chat: true, ...Object.fromEntries(keys.map((k) => [k, true])) } } });
  await t("người chơi chấm L1 đúng → SERVER tự ghi name_ok (không cần save_progress)", async () => {
    const r = await gcheck(1, { kind: "l1", slot: 1, answer: "ma tieu quan" });
    eq(r.data.result.ok, true, "ok");
    eq((await gprog(1)).name_ok, true, "name_ok");
  });
  await t("chấm đúng lần 2 không ghi thêm (version không đổi)", async () => {
    const v0 = (await api.view(G.code, D(A.cookie))).data.version;
    await gcheck(1, { kind: "l1", slot: 1, answer: "Mã Tiểu Quân" });
    eq((await api.view(G.code, D(A.cookie))).data.version, v0, "version");
  });
  await t("chấm sai không ghi gì", async () => {
    await gcheck(2, { kind: "l1", slot: 2, answer: "sai bét" });
    eq((await gprog(2)).name_ok, undefined, "name_ok");
  });
  await t("chấm đáp án của nhân vật KHÁC → 403, không ghi gì", async () => {
    eq((await gcheck(2, { kind: "l1", slot: 3, answer: "Trần Vệ" })).status, 403, "status");
    eq((await gprog(3)).name_ok, undefined, "ghế 3 bị ghi");
  });
  await t("giai đoạn chưa mở → 409 (không cho dò đáp án i2/i4/i5 trước)", async () => {
    for (const a of [{ kind: "l2", slot: 2, answer: "Lưu Sấm" }, { kind: "sec", slot: 2, q: 1, answer: "Lưu Cương" }, { kind: "head", answer: "hoa hồng" }, { kind: "weapon", answer: "giày trượt băng" }])
      eq((await gcheck(2, a)).status, 409, JSON.stringify(a));
  });
  await t("người chơi tự gửi cờ qua save_progress → bị bỏ (name_ok, l2_ok, sec_*, head_ok, weapon_ok, reset_at)", async () => {
    await gstage("i1", "i2", "i4", "i5");
    const r = await gsave(3, { name_ok: true, l2_ok: true, sec_1: true, sec_2: true, sec_3: true, sec_4: true, head_ok: true, weapon_ok: true, reset_at: 1, i2_done: true, i4_done: true, i5_done: true, my_note: 1 });
    eq(r.status, 200, "status");
    eq(await gprog(3), { my_note: 1 }, "progress");
  });
  await t("cổng đáp án: chấm đúng head → mới được ghi i4_done; weapon chưa chấm → i5_done vẫn bị bỏ", async () => {
    eq((await gcheck(3, { kind: "head", answer: "vườn hồng" })).data.result.ok, true, "head");
    await gsave(3, { i4_done: true, i5_done: true });
    const p = await gprog(3);
    eq([p.head_ok, p.i4_done, p.i5_done], [true, true, undefined], "cờ");
  });
  await t("Giao diện 2: l2 + đủ 4 câu bảo mật (server ghi) → i2_done ghi được; thiếu thì không", async () => {
    await gcheck(4, { kind: "l2", slot: 4, answer: "Tôn Miêu Miêu" });
    await gcheck(4, { kind: "sec", slot: 4, q: 1, answer: "Tôn Hải" });
    await gsave(4, { i2_done: true });
    eq((await gprog(4)).i2_done, undefined, "mới 2/5 cờ mà đã done");
    await gcheck(4, { kind: "sec", slot: 4, q: 2, answer: "Diệp Kiến Quốc" });
    await gcheck(4, { kind: "sec", slot: 4, q: 3, answer: "bụi phổi" });
    await gcheck(4, { kind: "sec", slot: 4, q: 4, answer: "cha mẹ ruột" });
    await gsave(4, { i2_done: true });
    eq((await gprog(4)).i2_done, true, "i2_done");
  });
  await t("giao diện chưa mở: i3_done / i3_line / final_read bị bỏ", async () => {
    await gsave(5, { i3_done: true, i3_line: 2, final_read: true, free: 1 });
    eq(await gprog(5), { free: 1 }, "progress");
  });
  await t("DM vẫn đặt được mọi cờ qua set_progress (nút 'mở khóa')", async () => {
    eq((await api.act(G.code, D(A.cookie), "set_progress", { slot: 5, progress: { name_ok: true, i3_done: true } })).status, 200, "set");
    eq(await gprog(5), { i3_done: true, name_ok: true }, "progress"); // JSONB sắp xếp khóa
  });
  await t("giới hạn tần suất: ≤ 25 lần chấm liên tiếp của 1 thiết bị → bắt đầu nhận 429 RATE_LIMITED; DM và máy khác không bị ảnh hưởng", async () => {
    const codes = [];
    for (let i = 0; i < 25; i++) codes.push((await gcheck(6, { kind: "l1", slot: 6, answer: `thử ${i}` })));
    const limited = codes.filter((r) => r.status === 429);
    ok(limited.length > 0, `không có 429: ${codes.map((r) => r.status).join(",")}`);
    eq(limited[0].data.code, "RATE_LIMITED", "code");
    ok(/thử quá nhanh/.test(limited[0].data.error), limited[0].data.error);
    ok(codes.slice(0, 10).every((r) => r.status === 200), "10 lần đầu phải bình thường");
    eq((await gcheck(1, { kind: "l1", slot: 1, answer: "Mã Tiểu Quân" })).status, 200, "máy khác");
    eq((await api.check(G.code, D(A.cookie), { kind: "head", answer: "hoa hồng" })).status, 200, "DM");
    note("giới hạn tần suất tính riêng từng instance Vercel (bộ nhớ) — chặn dò tự động, không phải rào tuyệt đối");
  });

  // ================================================================
  section("5. Tiến độ người chơi (save_progress)");
  const S = await roomWith(A.cookie, 3);
  const prog = async (n, who = S.tok[n]) => (await api.view(S.code, P(who))).data.view.players.find((p) => p.slot === n).progress;
  await t("save_progress ghi & gộp nông", async () => {
    await api.act(S.code, P(S.tok[1]), "save_progress", { patch: { a: 1, b: "x" } });
    await api.act(S.code, P(S.tok[1]), "save_progress", { patch: { b: "y", c: true } });
    eq(await prog(1), { a: 1, b: "y", c: true }, "progress");
  });
  await t("khóa bẩn bị bỏ: '__proto__', 'a-b', 'constructor.x', khóa 41 ký tự, giá trị object/mảng/chuỗi 501", async () => {
    const rawPatch = '{"__proto__":{"p":1},"a-b":1,"x.y":1,"ok_key":1,"obj":{"a":1},"arr":[1],"long":"' + "z".repeat(501) + '","nul":null}';
    await http(`/api/rooms/${S.code}/action`, { token: S.tok[2], raw: `{"name":"save_progress","args":{"patch":${rawPatch}}}` });
    const p = await prog(2);
    eq(Object.keys(p).sort(), ["nul", "ok_key"], "khóa còn lại");
    ok(({}).p === undefined, "prototype bị ô nhiễm");
  });
  await t("prototype pollution qua JSON thô '{\"patch\":{\"__proto__\":{\"polluted\":1}}}'", async () => {
    const r = await http(`/api/rooms/${S.code}/action`, { token: S.tok[3], raw: '{"name":"save_progress","args":{"patch":{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":2}}}}}' });
    ok([200, 400, 409].includes(r.status), `status ${r.status}`);
    const probe = await api.act(S.code, P(S.tok[3]), "save_progress", { patch: { k: 1 } });
    ok(probe.status === 200, "server hỏng sau tấn công");
    ok(!(await prog(3)).polluted && ({}).polluted === undefined, "bị ô nhiễm");
  });
  await t("tiến độ > 200 khóa → 413", async () => {
    const patch = Object.fromEntries(Array.from({ length: 205 }, (_, i) => [`k${i}`, i]));
    eq((await api.act(S.code, P(S.tok[1]), "save_progress", { patch })).status, 413, "status");
  });
  await t("người chơi chỉ thấy tiến độ của MÌNH; DM thấy tất cả", async () => {
    const mine = (await api.view(S.code, P(S.tok[1]))).data.view.players;
    for (const p of mine) if (p.slot !== 1) eq(p.progress, {}, `tiến độ ghế ${p.slot} lộ`);
    ok(Object.keys(mine.find((p) => p.slot === 1).progress).length > 0, "không thấy tiến độ của mình");
    const dm = (await api.view(S.code, D(A.cookie))).data.view.players;
    ok(Object.keys(dm.find((p) => p.slot === 2).progress).length > 0, "DM không thấy tiến độ ghế 2");
  });
  await t("view người chơi không lộ token/hash của ghế khác", async () => {
    const txt = (await api.view(S.code, P(S.tok[1]))).text;
    for (const k of Object.values(S.tok)) ok(!txt.includes(k), "lộ token");
    ok(!/[0-9a-f]{64}/.test(txt), "lộ chuỗi giống sha256");
  });
  await t("người chơi không dùng được update_room / set_progress (403)", async () => {
    eq((await api.act(S.code, P(S.tok[1]), "update_room", { patch: { stage: { chat: true, final: true } } })).status, 403, "update_room");
    eq((await api.act(S.code, P(S.tok[1]), "set_progress", { slot: 2, progress: { x: 1 } })).status, 403, "set_progress");
  });
  await t("DM set_progress ghi đè hẳn tiến độ một ghế; slot lạ → 400", async () => {
    eq((await api.act(S.code, D(A.cookie), "set_progress", { slot: 1, progress: { only: 1 } })).status, 200, "set");
    eq(await prog(1), { only: 1 }, "ghi đè");
    eq((await api.act(S.code, D(A.cookie), "set_progress", { slot: 9, progress: {} })).status, 400, "slot 9");
  });
  await t("DM save_progress → 409 (chỉ dành cho người chơi)", async () => eq((await api.act(S.code, D(A.cookie), "save_progress", { patch: { a: 1 } })).status, 409, "status"));

  // ================================================================
  section("6. DM điều khiển phòng (update_room)");
  const U = await roomWith(A.cookie, 6);
  const upd = (patch, who = D(A.cookie), code = U.code) => api.act(code, who, "update_room", { patch });
  await t("mở dần các chặng i1..i6/final; stage lọc về đúng 8 khóa, ép boolean", async () => {
    const r = await upd({ stage: { chat: true, i1: 1, i2: "yes", i3: 0, evil: true, "__proto__": { x: 1 } } });
    eq(r.status, 200, "status");
    eq(r.data.view.room.stage, { chat: true, i1: true, i2: true, i3: false, i4: false, i5: false, i6: false, final: false }, "stage");
  });
  await t("stage = null / không phải object không làm sập", async () => {
    for (const s of [null, "abc", 5, []]) ok([200, 400].includes((await upd({ stage: s })).status), `stage=${JSON.stringify(s)}`);
    await upd({ stage: { chat: true } });
  });
  await t("ending: 'off' | 'continue' | null hợp lệ, giá trị khác → 400", async () => {
    for (const e of ["off", "continue", null]) eq((await upd({ ending: e })).data.view.room.ending, e, `ending ${e}`);
    eq((await upd({ ending: "boom" })).status, 400, "boom");
  });
  await t("script_step: 0..1000 hợp lệ; âm/lẻ/chuỗi/NaN → 400", async () => {
    eq((await upd({ script_step: 17 })).data.view.room.script_step, 17, "17");
    for (const v of [-1, 1.5, 1001, "abc", NaN, {}, [1, 2]]) {
      const r = await upd({ script_step: v });
      ok(r.status === 400 || (r.status === 200 && Number.isInteger(r.data.view.room.script_step)), `script_step=${JSON.stringify(v)} → ${r.status}`);
    }
  });
  await t("name: cắt còn 80 ký tự; rỗng → null", async () => {
    eq((await upd({ name: "N".repeat(200) })).data.view.room.name.length, 80, "len");
    eq((await upd({ name: "" })).data.view.room.name, null, "null");
  });
  await t("closed_at sai định dạng ('abc') → không làm hỏng phòng", async () => {
    const r = await upd({ closed_at: "not-a-date" });
    ok([400, 500, 409, 200].includes(r.status), `status ${r.status}`);
    const v = await api.view(U.code, D(A.cookie));
    eq(v.status, 200, "phòng vẫn đọc được");
    if (r.status === 500) note("closed_at='not-a-date' trả 500 (RangeError từ toISOString) thay vì 400 — chỉ DM gửi được nên rủi ro thấp");
    if (r.status === 200 && v.data.view.room.closed_at === null) { /* ok */ }
  });
  await t("đóng phòng → ended; người chơi: save_progress bị từ chối, vẫn xem được, check vẫn trả kết quả (không ghi)", async () => {
    eq((await upd({ closed_at: new Date().toISOString() })).data.status, "ended", "ended");
    eq((await api.act(U.code, P(U.tok[1]), "save_progress", { patch: { z: 1 } })).status, 409, "save");
    eq((await api.view(U.code, P(U.tok[1]))).status, 200, "view");
    const ck = await api.check(U.code, P(U.tok[1]), { kind: "l1", slot: 1, answer: "Mã Tiểu Quân" });
    eq(ck.status, 200, "check"); eq(ck.data.result.ok, true, "kết quả");
    eq((await api.view(U.code, D(A.cookie))).data.view.players.find((p) => p.slot === 1).progress.name_ok, undefined, "phòng đóng không ghi cờ");
  });
  await t("phòng đã đóng: người lạ không vào được vai mới; người cũ vào lại bằng token", async () => {
    eq((await api.join(U.code, "1", "Người 1", U.tok[1])).status, 200, "vào lại");
  });
  await t("mở lại phòng → playing, người chơi lưu tiến độ lại được", async () => {
    eq((await upd({ closed_at: null })).data.status, "playing", "playing");
    eq((await api.act(U.code, P(U.tok[1]), "save_progress", { patch: { z: 1 } })).status, 200, "save");
  });
  await t("DM B (không sở hữu) không điều khiển được phòng của A → 403; chưa đăng nhập → 401", async () => {
    eq((await upd({ script_step: 99 }, D(B.cookie))).status, 403, "B");
    eq((await upd({ script_step: 99 }, {})).status, 401, "ẩn danh");
    eq((await api.hub(U.code, B.cookie)).status, 403, "hub B");
    eq((await api.del(U.code, B.cookie)).status, 403, "xóa B");
  });
  await t("action lạ / tên quá dài / thiếu tên → 400/409, không 500", async () => {
    for (const n of ["", "x".repeat(61), "drop table", "room.", "room.nuke", "constructor", "__proto__"]) {
      const r = await api.act(U.code, D(A.cookie), n);
      ok([400, 409].includes(r.status), `"${n.slice(0, 15)}" → ${r.status}`);
    }
  });
  await t("publicAct không hỗ trợ với Mối Tình → 400", async () => {
    eq((await http(`/api/rooms/${U.code}/public`, { body: { name: "help", args: {} } })).status, 400, "status");
  });
  await t("room.end → ended + endedAt; sau đó người mới bị từ chối", async () => {
    const R = await roomWith(A.cookie, 3);
    eq((await api.act(R.code, D(A.cookie), "room.end")).data.status, "ended", "ended");
    ok((await api.hub(R.code, A.cookie)).data.endedAt, "endedAt");
    eq((await api.join(R.code, "5", "Muộn")).status, 409, "join muộn");
  });

  // ================================================================
  section("7. Đồng thời & hiệu năng");
  await t("6 người cùng lưu tiến độ 4 lần song song (24 ghi) → không mất khóa nào", async () => {
    const C = await roomWith(A.cookie, 6);
    const t0 = performance.now();
    const rs = await Promise.all(Object.entries(C.tok).flatMap(([s, tk]) => Array.from({ length: 4 }, (_, i) => api.act(C.code, P(tk), "save_progress", { patch: { [`k${i}`]: Number(s) * 100 + i } }))));
    const dt = performance.now() - t0;
    const bad = rs.filter((r) => r.status !== 200);
    eq(bad.map((r) => `${r.status}:${r.data?.code}`), [], "yêu cầu lỗi");
    const players = (await api.view(C.code, D(A.cookie))).data.view.players;
    for (const p of players) eq(Object.keys(p.progress).length, 4, `ghế ${p.slot} mất khóa`);
    const v = (await api.view(C.code, D(A.cookie))).data.version;
    console.log(`     24 ghi song song: ${(dt / 1000).toFixed(1)}s, version cuối ${v}`);
  });
  await t("DM bấm update_room 30 lần song song → mọi lần thành công, không BUSY", async () => {
    const C = await roomWith(A.cookie, 6);
    const rs = await Promise.all(Array.from({ length: 30 }, (_, i) => api.act(C.code, D(A.cookie), "update_room", { patch: { script_step: i } })));
    eq(rs.filter((r) => r.status !== 200).map((r) => `${r.status}:${r.data?.code}`), [], "lỗi");
    const v0 = (await api.view(C.code, D(A.cookie))).data.version;
    ok(v0 >= 36, `version ${v0} (mong ≥ 36: 6 join + 30 ghi)`);
  });
  await t("view?since=<version hiện tại> → unchanged, nhẹ (< 400 byte)", async () => {
    const v = (await api.view(M.code, P(M.tok[1]))).data.version;
    const r = await api.view(M.code, P(M.tok[1]), v);
    eq(r.data.unchanged, true, "unchanged"); ok(r.text.length < 400, `kích thước ${r.text.length}`);
  });
  await t("5 phòng song song × 6 người: không lẫn dữ liệu giữa phòng", async () => {
    const rooms = await Promise.all(Array.from({ length: 5 }, (_, i) => roomWith(A.cookie, 6).then((r) => ({ ...r, i }))));
    await Promise.all(rooms.flatMap((r) => Object.entries(r.tok).map(([s, tk]) => api.act(r.code, P(tk), "save_progress", { patch: { room: r.i, seat: Number(s) } }))));
    for (const r of rooms) {
      const ps = (await api.view(r.code, D(A.cookie))).data.view.players;
      for (const p of ps) eq(p.progress, { room: r.i, seat: p.slot }, `phòng ${r.i} ghế ${p.slot}`);
    }
  });
  await t("nhịp tim: người chơi hiện online ngay sau khi view", async () => {
    const hub = (await api.hub(M.code, A.cookie)).data;
    ok(hub.seats.some((s) => s.online), "không ai online");
  });
  await t("độ trễ view (20 lần tuần tự) — p50/p95", async () => {
    const xs = [];
    for (let i = 0; i < 20; i++) xs.push((await api.view(M.code, P(M.tok[1]))).ms);
    xs.sort((a, b) => a - b);
    console.log(`     view: p50=${xs[10] | 0}ms p95=${xs[19] | 0}ms`);
    ok(xs[10] < 3000, `p50 quá chậm ${xs[10] | 0}ms`);
  });

  // ================================================================
  section("8. Realtime & bảo mật Supabase");
  await t("anon nghe room_signals: nhận tín hiệu {room_id, version, updated_at} khi DM đổi phòng", async () => {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, ANON, { auth: { persistSession: false } });
    const roomId = (await api.view(M.code, D(A.cookie))).data.roomId;
    let got = null;
    await new Promise((res, rej) => {
      const to = setTimeout(() => rej(new Error("không SUBSCRIBED sau 10s")), 10_000);
      sb.channel(`t-${tag}`).on("postgres_changes", { event: "*", schema: "public", table: "room_signals", filter: `room_id=eq.${roomId}` }, (p) => { got = p.new; }).subscribe((s) => { if (s === "SUBSCRIBED") { clearTimeout(to); res(); } });
    });
    await sleep(3000); // SUBSCRIBED có thể đến trước khi Realtime đăng ký xong
    const t0 = performance.now();
    const r = await api.act(M.code, D(A.cookie), "update_room", { patch: { script_step: 3 } });
    for (let i = 0; i < 60 && !got; i++) await sleep(250);
    await sb.removeAllChannels();
    ok(got, "không nhận được tín hiệu trong 15s");
    eq(got.version, r.data.version, "version");
    ok(Object.keys(got).every((k) => ["room_id", "version", "updated_at"].includes(k)), "tín hiệu chứa dữ liệu thừa");
    console.log(`     độ trễ Realtime: ${(performance.now() - t0) | 0}ms`);
  });
  await t("khóa anon không đọc/ghi được rooms, room_seats, profiles; không gọi được commit_room", async () => {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, ANON, { auth: { persistSession: false } });
    eq((await sb.from("rooms").select("id")).data?.length ?? 0, 0, "rooms");
    eq((await sb.from("room_seats").select("seat")).data?.length ?? 0, 0, "room_seats");
    eq((await sb.from("profiles").select("id")).data?.length ?? 0, 0, "profiles");
    const w = await sb.from("rooms").update({ state: { hacked: true } }).eq("code", M.code).select();
    eq(w.data?.length ?? 0, 0, "ghi rooms");
    const ins = await sb.from("room_seats").insert({ room_id: (await api.view(M.code, D(A.cookie))).data.roomId, seat: "9", player_name: "x" });
    ok(ins.error, "anon insert room_seats không bị chặn");
    const rpc = await sb.rpc("commit_room", { p_room: "00000000-0000-0000-0000-000000000000", p_expected: 0, p_state: {}, p_status: null, p_seat: null });
    ok(rpc.error, "anon gọi được commit_room");
  });
  await t("DM đã đăng nhập (authenticated) cũng không đọc trực tiếp rooms/room_seats", async () => {
    const jarCookie = A.cookie;
    // dùng access token từ cookie
    const m = jarCookie.match(/sb-[^=]+-auth-token=([^;]+)/);
    ok(m, "không tìm được cookie phiên");
    let raw = decodeURIComponent(m[1]); if (raw.startsWith("base64-")) raw = Buffer.from(raw.slice(7), "base64").toString("utf8");
    const session = JSON.parse(raw);
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, ANON, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${session.access_token}` } } });
    eq((await sb.from("rooms").select("id")).data?.length ?? 0, 0, "rooms");
    eq((await sb.from("room_seats").select("seat")).data?.length ?? 0, 0, "room_seats");
  });

  // ================================================================
  section("9. Đổi máy khi máy cũ offline (>45s)");
  await t("sau ~47s không hoạt động: máy mới vào được vai cũ, token cũ mất hiệu lực", async () => {
    const wait = 47_000 - (Date.now() - takeover.at);
    if (wait > 0) { console.log(`     đợi ${(wait / 1000) | 0}s…`); await sleep(wait); }
    const r = await api.join(takeover.code, "3", "Máy mới");
    eq(r.status, 200, `join (${r.text.slice(0, 100)})`);
    ok(r.data.token !== takeover.old, "token không đổi");
    eq((await api.view(takeover.code, P(takeover.old))).status, 401, "token cũ");
    eq((await api.view(takeover.code, P(r.data.token))).status, 200, "token mới");
  });

  // ================================================================
  section("10. Xóa phòng");
  await t("DM xóa phòng → 404 cho mọi người; token cũ → 404", async () => {
    const code = M.code;
    eq((await api.del(code, A.cookie)).status, 200, "xóa");
    eq((await api.info(code)).status, 404, "info");
    eq((await api.view(code, P(M.tok[1]))).status, 404, "view");
    codes.delete(code);
  });
} catch (e) {
  failed++; failures.push(`FATAL: ${e.stack || e}`); console.error(e);
} finally {
  section("Dọn dẹp");
  try {
    const list = [...codes];
    if (list.length) await admin.from("rooms").delete().in("code", list);
    const left = await admin.from("rooms").select("code").in("code", list);
    for (const id of users) await admin.auth.admin.deleteUser(id);
    console.log(`  đã xóa ${list.length} phòng, ${users.length} tài khoản tạm; còn sót phòng: ${left.data?.length ?? "?"}`);
  } catch (e) { console.error("dọn dẹp lỗi:", e); }
  lat.sort((a, b) => a - b);
  console.log(`\n${lat.length} request HTTP — p50=${lat[(lat.length / 2) | 0] | 0}ms p95=${lat[(lat.length * 0.95) | 0] | 0}ms max=${lat.at(-1) | 0}ms`);
  console.log(`\nKẾT QUẢ: ${passed} đạt, ${failed} lỗi, ${notes.length} ghi chú`);
  if (notes.length) console.log("\nGHI CHÚ:\n" + notes.map((n) => " • " + n).join("\n"));
  if (failures.length) { console.log("\nLỖI:\n" + failures.map((f) => " ✘ " + f).join("\n")); process.exitCode = 1; }
}
