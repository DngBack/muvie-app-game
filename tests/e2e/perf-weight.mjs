#!/usr/bin/env node
/**
 * Đo trọng lượng tải của các trang người chơi hay mở (Chrome headless, điện thoại ảo 390×844, không dùng cache).
 *   BASE=https://muvie-app-game.vercel.app node tests/e2e/perf-weight.mjs
 * In số request, tổng KB theo loại tài nguyên và 3 file nặng nhất. Cần Chrome cài ở đường dẫn mặc định (đổi bằng CHROME).
 */
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const BASE = process.env.BASE || "http://localhost:3000";
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9336;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(path.join(tmpdir(), "w-"))}`, "--no-first-run", "--disable-gpu", "about:blank"], { stdio: "ignore" });
try {
  let wsUrl; for (let i = 0; i < 60 && !wsUrl; i++) { await sleep(300); try { wsUrl = (await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()).webSocketDebuggerUrl; } catch { /* chưa lên */ } }
  const ws = new WebSocket(wsUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0; const pend = new Map(); const hs = [];
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const x = pend.get(d.id); pend.delete(d.id); if (d.error) x.rej(new Error(d.error.message)); else x.res(d.result); } else hs.forEach((h) => h(d)); };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
  for (const [name, url] of [["Trang chủ /", "/"], ["Chọn vai /join/<mã>", "/join/12345678"], ["Game Mối Tình /g/moitinh/<mã>/play", "/g/moitinh/12345678/play"], ["Đăng nhập DM", "/dm/login"]]) {
    const { browserContextId } = await send("Target.createBrowserContext");
    const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    const reqs = new Map(); let total = 0; let fired = false;
    hs.length = 0;
    hs.push((d) => {
      if (d.sessionId !== sessionId) return;
      if (d.method === "Network.requestWillBeSent") reqs.set(d.params.requestId, { url: d.params.request.url, type: d.params.type, bytes: 0 });
      if (d.method === "Network.loadingFinished") { const r = reqs.get(d.params.requestId); if (r) { r.bytes = d.params.encodedDataLength; total += d.params.encodedDataLength; } }
      if (d.method === "Page.loadEventFired") fired = true;
    });
    await s("Network.enable"); await s("Page.enable"); await s("Network.setCacheDisabled", { cacheDisabled: true });
    await s("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    const start = Date.now(); await s("Page.navigate", { url: BASE + url });
    for (let i = 0; i < 150 && !fired; i++) await sleep(100);
    const loadMs = Date.now() - start; await sleep(2500);
    const by = {}; for (const r of reqs.values()) { by[r.type] = by[r.type] || { n: 0, kb: 0 }; by[r.type].n++; by[r.type].kb += r.bytes / 1024; }
    const top = [...reqs.values()].sort((a, b) => b.bytes - a.bytes).slice(0, 3).map((r) => `${(r.bytes / 1024).toFixed(0)}KB ${r.url.split("/").slice(-1)[0].slice(0, 36)}`);
    console.log(`${name}: tải xong ${loadMs}ms | ${reqs.size} request | ${(total / 1024).toFixed(0)} KB | ${Object.entries(by).map(([k, v]) => `${k} ${v.n}/${v.kb.toFixed(0)}KB`).join(", ")}\n   nặng nhất: ${top.join(" · ")}`);
  }
  ws.close();
} finally { chrome.kill(); }
