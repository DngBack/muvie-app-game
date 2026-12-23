#!/usr/bin/env node
/**
 * Stress test qua HTTP trên server đang chạy + Supabase thật.
 *   npx next start -p 3100            (hoặc npm run dev)
 *   E2E_BASE=http://localhost:3100 npm run test:stress
 *
 * Quy mô chỉnh bằng biến môi trường: STRESS_DMS (3), STRESS_ROOMS_PER_DM (10), STRESS_WAVE (40 request đồng thời).
 * Mọi dữ liệu có tiền tố STRESS-<tag>, được xóa ở cuối (kể cả khi lỗi) và kiểm tra lại không còn sót.
 */
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { randomBytes } from "node:crypto";

const BASE = process.env.E2E_BASE || "http://localhost:3000";
const URL_ = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const DMS = Number(process.env.STRESS_DMS || 3);
const PER_DM = Number(process.env.STRESS_ROOMS_PER_DM || 10);
const WAVE = Number(process.env.STRESS_WAVE || 40);
const admin = createClient(URL_, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const tag = randomBytes(3).toString("hex");
const PREFIX = `STRESS-${tag}`;
const SCEN = ["bouquet", "ganhhatohop", "moitinh"];

// ---------------------------------------------------------------- tiện ích
const lat = new Map(); // nhãn → [ms]
const statuses = new Map(); // nhãn → {status: count}
async function http(label, path, { method, body, token, cookie } = {}) {
  const t0 = performance.now();
  let status = 0, data = null, text = "";
  try {
    const res = await fetch(BASE + path, {
      method: method ?? (body === undefined ? "GET" : "POST"),
      headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(60_000),
    });
    status = res.status; text = await res.text();
    try { data = JSON.parse(text); } catch { /* html */ }
  } catch (e) { status = -1; text = String(e); }
  const ms = performance.now() - t0;
  (lat.get(label) ?? lat.set(label, []).get(label)).push(ms);
  const st = statuses.get(label) ?? statuses.set(label, {}).get(label);
  st[status] = (st[status] ?? 0) + 1;
  return { status, data, text, ms };
}
/** Chạy fn cho từng phần tử, tối đa `limit` cái đồng thời. */
async function pool(items, limit, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}
const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0; };
let pass = 0, fail = 0; const failures = [];
function check(name, cond, detail = "") {
  if (cond) { pass++; console.log(`  ✔ ${name}`); } else { fail++; failures.push(`${name} ${detail}`); console.log(`  ✘ ${name} ${detail}`); }
}
const section = (s) => console.log(`\n■ ${s}`);

async function login(email, password) {
  const jar = new Map();
  const sb = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL, ANON, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (l) => l.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))) } });
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
}
const userIds = [];
async function makeDm(i) {
  const email = `stress-${i}-${tag}@muvie.test`, password = `S-${randomBytes(8).toString("hex")}`;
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
  userIds.push(id);
  const p = await admin.from("profiles").upsert({ id, display_name: `${PREFIX} ${i}`, role: "dm", active: true });
  if (p.error) throw p.error;
  return { id, cookie: await login(email, password) };
}

// ---------------------------------------------------------------- chạy
console.log(`STRESS ${PREFIX} → ${BASE}  (${DMS} DM × ${PER_DM} phòng, sóng ${WAVE} request đồng thời)`);
const health = await http("health", "/api/health");
if (health.status !== 200) { console.error("Server chưa sẵn sàng."); process.exit(1); }

const rooms = []; // {code, scenario, dm, seats, tokens: {seat: token}}
const t00 = performance.now();
try {
  section("A. Chuẩn bị & tạo hàng loạt phòng");
  const dms = await Promise.all(Array.from({ length: DMS }, (_, i) => makeDm(i)));
  check(`tạo ${DMS} DM và đăng nhập`, dms.length === DMS);
  const jobs = dms.flatMap((dm, d) => Array.from({ length: PER_DM }, (_, i) => ({ dm, scenario: SCEN[(d + i) % 3], n: d * PER_DM + i })));
  const created = await pool(jobs, WAVE, async (j) => {
    const r = await http("createRoom", "/api/rooms", { cookie: j.dm.cookie, body: { scenarioId: j.scenario, title: `${PREFIX} #${j.n}` } });
    if (r.status === 200) rooms.push({ code: r.data.code, scenario: j.scenario, dm: j.dm, tokens: {} });
    return r;
  });
  check(`tạo ${jobs.length} phòng đồng thời: không lỗi`, created.every((r) => r.status === 200), JSON.stringify(statuses.get("createRoom")));
  check("mã phòng không trùng", new Set(rooms.map((r) => r.code)).size === rooms.length);
  for (const r of rooms) { const info = await http("publicInfo", `/api/rooms/${r.code}`); r.seats = info.data?.seats?.map((s) => s.id) ?? []; if (!r.seats.length) break; }
  check("mọi phòng có đủ 6 vai", rooms.every((r) => r.seats?.length === 6));

  section("B. Người chơi ào vào: mọi vai của mọi phòng cùng lúc");
  const joins = rooms.flatMap((r) => r.seats.map((seat) => ({ r, seat })));
  const jr = await pool(joins, WAVE, async ({ r, seat }) => {
    const x = await http("join", `/api/rooms/${r.code}/join`, { body: { seat, name: `Người ${seat}` } });
    if (x.status === 200) r.tokens[seat] = x.data.token;
    return x;
  });
  check(`${joins.length} lượt nhận vai đồng thời: toàn bộ 200`, jr.every((x) => x.status === 200), JSON.stringify(statuses.get("join")));
  check("không có 5xx/timeout", jr.every((x) => x.status > 0 && x.status < 500));
  const tokens = rooms.flatMap((r) => Object.values(r.tokens));
  check("token không trùng nhau", new Set(tokens).size === tokens.length);
  const { count: seatCount } = await admin.from("room_seats").select("*", { count: "exact", head: true }).in("room_id", (await admin.from("rooms").select("id").like("title", `${PREFIX}%`)).data.map((x) => x.id));
  check(`DB có đúng ${joins.length} ghế`, seatCount === joins.length, `(thực tế ${seatCount})`);

  section("C. Tranh chấp: 8 thiết bị cùng giành 1 vai (trên Postgres thật)");
  // Dùng phòng chưa ai vào: tạo mới 6 phòng
  const fresh = [];
  for (let i = 0; i < 6; i++) {
    const r = await http("createRoom", "/api/rooms", { cookie: dms[0].cookie, body: { scenarioId: SCEN[i % 3], title: `${PREFIX} race ${i}` } });
    const info = await http("publicInfo", `/api/rooms/${r.data.code}`);
    fresh.push({ code: r.data.code, seat: info.data.seats[0].id, scenario: SCEN[i % 3] });
    rooms.push({ code: r.data.code, scenario: SCEN[i % 3], dm: dms[0], tokens: {}, seats: [] });
  }
  for (const f of fresh) {
    const res = await Promise.all(Array.from({ length: 8 }, (_, k) => http("joinRace", `/api/rooms/${f.code}/join`, { body: { seat: f.seat, name: `Máy ${k}` } })));
    const won = res.filter((x) => x.status === 200).length, lost409 = res.filter((x) => x.status === 409).length, other = res.filter((x) => ![200, 409].includes(x.status)).map((x) => x.status);
    check(`${f.scenario}: 8 máy giành 1 vai → 1 thắng, 7 bị 409`, won === 1 && lost409 === 7, `(thắng ${won}, 409: ${lost409}, khác: ${other})`);
    f.token = res.find((x) => x.status === 200)?.data.token;
  }
  // Nhiều thiết bị giành lại vai đã bị DM giải phóng
  const f0 = fresh[0];
  await http("act", `/api/rooms/${f0.code}/action`, { cookie: dms[0].cookie, body: { name: "room.release", args: { seat: f0.seat } } });
  const rel = await Promise.all(Array.from({ length: 6 }, (_, k) => http("joinRace", `/api/rooms/${f0.code}/join`, { body: { seat: f0.seat, name: `Mới ${k}` } })));
  check("vai vừa được giải phóng: 6 máy giành → đúng 1 thắng", rel.filter((x) => x.status === 200).length === 1 && rel.every((x) => [200, 409].includes(x.status)), JSON.stringify(rel.map((x) => x.status)));
  const oldTok = f0.token;
  const oldView = await http("view", `/api/rooms/${f0.code}/view`, { token: oldTok });
  check("token cũ của vai bị giải phóng → 401 SEAT_LOST", oldView.status === 401 && oldView.data?.code === "SEAT_LOST");

  section("D. Ghi dồn dập vào CÙNG một phòng (khóa lạc quan + thử lại)");
  const mt = rooms.find((r) => r.scenario === "moitinh" && Object.keys(r.tokens).length === 6);
  const PER = Number(process.env.STRESS_BURST || 10);
  const writes = Object.entries(mt.tokens).flatMap(([seat, token]) => Array.from({ length: PER }, (_, i) => ({ seat, token, i })));
  const wr = await pool(writes, writes.length, (w) => http("write", `/api/rooms/${mt.code}/action`, { token: w.token, body: { name: "save_progress", args: { patch: { ["k" + w.i]: w.i } } } }));
  const busy = wr.filter((x) => x.data?.code === "BUSY").length;
  check(`${writes.length} lần ghi đồng thời vào một phòng: tất cả thành công`, wr.every((x) => x.status === 200), `(BUSY: ${busy}; ${JSON.stringify(statuses.get("write"))})`);
  const dmv = await http("view", `/api/rooms/${mt.code}/view`, { cookie: mt.dm.cookie });
  const keys = dmv.data?.view?.players?.map((p) => Object.keys(p.progress).length);
  check(`mỗi người có đủ ${PER} khóa tiến độ (không mất ghi)`, keys?.every((n) => n === PER), JSON.stringify(keys));
  const bq = rooms.find((r) => r.scenario === "ganhhatohop" && Object.keys(r.tokens).length === 6);
  await http("act", `/api/rooms/${bq.code}/action`, { cookie: bq.dm.cookie, body: { name: "open_stage", args: { stage: "fans" } } });
  const feed = (await http("view", `/api/rooms/${bq.code}/view`, { cookie: bq.dm.cookie })).data?.view?.feed ?? [];
  const lk = await pool(Object.values(bq.tokens), 6, (token) => http("write", `/api/rooms/${bq.code}/action`, { token, body: { name: "like", args: { postId: feed[0]?.id } } }));
  check("Gánh Hát: 6 người cùng like 1 bài → không 5xx", lk.every((x) => x.status === 200), JSON.stringify(lk.map((x) => x.status)));
  const after = (await http("view", `/api/rooms/${bq.code}/view`, { cookie: bq.dm.cookie })).data?.view?.feed?.find((p) => p.id === feed[0]?.id);
  check("số like = 6, không trùng", after?.likes?.length === 6 && new Set(after.likes).size === 6, JSON.stringify(after?.likes));

  section("E. Tải đọc: mọi người chơi poll view (có ?since) + DM xem hub");
  const full = rooms.filter((r) => Object.keys(r.tokens).length === 6);
  const viewers = full.flatMap((r) => Object.values(r.tokens).map((token) => ({ r, token })));
  const first = await pool(viewers, WAVE, ({ r, token }) => http("view", `/api/rooms/${r.code}/view`, { token }));
  check(`${viewers.length} view đầu: 200`, first.every((x) => x.status === 200), JSON.stringify(statuses.get("view")));
  const ver = new Map(first.map((x, i) => [i, x.data?.version]));
  const second = await pool(viewers, WAVE, ({ r, token }, i) => http("viewSince", `/api/rooms/${r.code}/view?since=${ver.get(i)}`, { token }));
  check("view lại với ?since → unchanged", second.every((x) => x.status === 200 && x.data?.unchanged === true), JSON.stringify(statuses.get("viewSince")));
  const hubs = await pool(full, WAVE, (r) => http("hub", `/api/rooms/${r.code}/hub`, { cookie: r.dm.cookie }));
  check("hub của DM: 200, thấy đủ 6 người online", hubs.every((x) => x.status === 200 && x.data?.seats?.filter((s) => s.online).length === 6));
  const lists = await Promise.all(dms.map((d) => http("listRooms", "/api/rooms", { cookie: d.cookie })));
  check("danh sách phòng từng DM chỉ chứa phòng của mình", lists.every((x, i) => x.status === 200 && x.data.rooms.every((r) => rooms.find((q) => q.code === r.code)?.dm === dms[i])));

  section("F. Phân quyền chéo khi nhiều phòng");
  const [ra, rb] = [rooms.find((r) => r.dm === dms[0] && Object.keys(r.tokens).length === 6), rooms.find((r) => r.dm === dms[1] && Object.keys(r.tokens).length === 6)];
  const cross = await Promise.all([
    http("authz", `/api/rooms/${rb.code}/view`, { token: Object.values(ra.tokens)[0] }),
    http("authz", `/api/rooms/${rb.code}/hub`, { cookie: dms[0].cookie }),
    http("authz", `/api/rooms/${rb.code}`, { method: "DELETE", cookie: dms[0].cookie }),
    http("authz", `/api/rooms/${rb.code}/action`, { token: Object.values(rb.tokens)[0], body: { name: "room.end", args: {} } }),
    http("authz", `/api/rooms/${rb.code}/view`, { token: "x".repeat(5000) }),
  ]);
  check("token phòng A không xem được phòng B (401)", cross[0].status === 401);
  check("DM A không đọc hub / xóa phòng của DM B (403)", cross[1].status === 403 && cross[2].status === 403);
  check("người chơi không kết thúc được phòng (403)", cross[3].status === 403);
  check("token dài 5000 ký tự → 401, không 5xx", cross[4].status === 401);

  section("G. Đầu vào rác qua HTTP");
  const junk = await Promise.all([
    http("junk", `/api/rooms/${ra.code}/action`, { token: Object.values(ra.tokens)[0], body: { name: "x".repeat(100) } }),
    http("junk", `/api/rooms/${ra.code}/join`, { body: { seat: ra.seats[0], name: "x".repeat(200) } }),
    http("junk", `/api/rooms/${ra.code}/join`, { body: { seat: {}, name: [] } }),
    http("junk", `/api/rooms/${ra.code}/action`, { token: Object.values(ra.tokens)[0], body: "không phải object" }),
    http("junk", `/api/rooms/${ra.code}/action`, { token: Object.values(ra.tokens)[0], body: { name: "like", args: null } }),
    http("junk", `/api/rooms`, { cookie: dms[0].cookie, body: { scenarioId: { $ne: 1 }, title: "x" } }),
    http("junk", `/api/rooms`, { cookie: dms[0].cookie, body: { scenarioId: "bouquet", title: "t".repeat(5000) } }),
    http("junk", `/api/rooms/1%27%20OR%201=1/view`),
    http("junk", `/api/rooms/${ra.code}/public`, { body: { name: "help", args: {} } }),
  ]);
  check("rác đầu vào → luôn 4xx, không 5xx", junk.every((x) => x.status >= 400 && x.status < 500 || (x.status === 200 && x.data?.ok)), JSON.stringify(junk.map((x) => x.status)));
  const big = await http("junk", `/api/rooms/${ra.code}/action`, { token: Object.values(ra.tokens)[0], body: { name: "save_progress", args: { patch: { a: "x".repeat(2_000_000) } } } });
  check("body 2MB → bị từ chối 413/4xx", big.status >= 400 && big.status < 500, `(nhận ${big.status})`);
  const extra = junk[6];
  if (extra.status === 200 && extra.data?.code) rooms.push({ code: extra.data.code, dm: dms[0], tokens: {}, seats: [] });

  section("H. Kết thúc hàng loạt rồi xóa hàng loạt");
  const ends = await pool(full, WAVE, (r) => http("act", `/api/rooms/${r.code}/action`, { cookie: r.dm.cookie, body: { name: "room.end", args: {} } }));
  check(`kết thúc ${full.length} phòng song song`, ends.every((x) => x.status === 200 && x.data?.status === "ended"), JSON.stringify(statuses.get("act")));
  const late = await http("join", `/api/rooms/${full[0].code}/join`, { body: { seat: full[0].seats[0], name: "Muộn" } });
  check("phòng đã kết thúc: người cũ vào lại 200 hoặc 409, không 5xx", [200, 409].includes(late.status), String(late.status));
} catch (e) {
  fail++; failures.push(`NGOẠI LỆ: ${e.stack || e}`); console.log("\n✘ NGOẠI LỆ:", e);
} finally {
  section("Dọn dẹp & kiểm tra không sót dữ liệu");
  const del = await pool(rooms, WAVE, (r) => http("deleteRoom", `/api/rooms/${r.code}`, { method: "DELETE", cookie: r.dm.cookie }));
  check("xóa hàng loạt qua API", del.every((x) => [200, 404].includes(x.status)), JSON.stringify(statuses.get("deleteRoom")));
  await admin.from("rooms").delete().like("title", `${PREFIX}%`); // dự phòng nếu thiếu cookie/lỗi giữa chừng
  for (const id of userIds) await admin.auth.admin.deleteUser(id);
  const left = await admin.from("rooms").select("id", { count: "exact", head: true }).like("title", `${PREFIX}%`);
  const profs = await admin.from("profiles").select("id", { count: "exact", head: true }).like("display_name", `${PREFIX}%`);
  check("không còn phòng STRESS trong DB", left.count === 0, `(${left.count})`);
  check("không còn tài khoản STRESS", profs.count === 0, `(${profs.count})`);
}

const total = ((performance.now() - t00) / 1000).toFixed(1);
console.log(`\n=== Độ trễ phía client (ms, gồm mạng tới server local + server tới Supabase) ===`);
console.log("nhãn".padEnd(12), "n".padStart(5), "p50".padStart(7), "p95".padStart(7), "p99".padStart(7), "max".padStart(7), "  mã trạng thái");
for (const [k, v] of [...lat].sort()) console.log(k.padEnd(12), String(v.length).padStart(5), pct(v, 50).toFixed(0).padStart(7), pct(v, 95).toFixed(0).padStart(7), pct(v, 99).toFixed(0).padStart(7), Math.max(...v).toFixed(0).padStart(7), " ", JSON.stringify(statuses.get(k)));
const all = [...lat.values()].flat();
console.log(`\nTổng ${all.length} request trong ${total}s (~${(all.length / Number(total)).toFixed(0)} req/s)`);
console.log(fail ? `\n✘ ${pass} đạt, ${fail} lỗi\n${failures.map((f) => "  - " + f).join("\n")}` : `\n✔ ${pass} đạt, 0 lỗi`);
process.exit(fail ? 1 : 0);
