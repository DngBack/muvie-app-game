"use client";
/** Phiên người chơi lưu ở trình duyệt: mỗi phòng một token thiết bị. Không cần tài khoản. */

export interface PlayerSession {
  code: string;
  token: string;
  seat: string;
  scenarioId: string;
  name: string;
  at: number;
}

const KEY = "muvie.player.sessions";

function readAll(): Record<string, PlayerSession> {
  try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; }
}
function writeAll(v: Record<string, PlayerSession>) {
  try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* chế độ ẩn danh đầy bộ nhớ */ }
}

export function getSession(code: string): PlayerSession | null {
  return readAll()[code] ?? null;
}
export function saveSession(s: Omit<PlayerSession, "at">) {
  const all = readAll();
  all[s.code] = { ...s, at: Date.now() };
  // Giữ 20 phòng gần nhất.
  const keep = Object.values(all).sort((a, b) => b.at - a.at).slice(0, 20);
  writeAll(Object.fromEntries(keep.map((x) => [x.code, x])));
}
export function dropSession(code: string) {
  const all = readAll();
  delete all[code];
  writeAll(all);
}
export function listSessions(): PlayerSession[] {
  return Object.values(readAll()).sort((a, b) => b.at - a.at);
}

/** Đường dẫn vào game của người chơi. */
export const playUrl = (scenarioId: string, code: string) => `/g/${scenarioId}/${code}/play`;
/** Đường dẫn bảng điều khiển game của DM. */
export const consoleUrl = (scenarioId: string, code: string) => `/g/${scenarioId}/${code}/dm`;
