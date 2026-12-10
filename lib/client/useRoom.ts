"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "../supabase/browser";
import { api, ApiError } from "./api";

export interface RoomPayload<V = any> {
  roomId: string;
  code: string;
  scenarioId: string;
  title: string | null;
  status: "lobby" | "playing" | "ended";
  version: number;
  viewer: { kind: "dm" } | { kind: "player"; seat: string };
  view: V;
}

const HEARTBEAT_MS = 20_000; // vừa là nhịp tim online, vừa là lưới an toàn khi Realtime rớt âm thầm
const OFFLINE_POLL_MS = 4_000;

/**
 * Kết nối một phòng: tải view, nghe tín hiệu Realtime (bảng room_signals), tự tải lại khi quay lại tab / có mạng.
 * onLost: thiết bị không còn giữ vai (DM giải phóng / máy khác lấy vai) hoặc DM hết phiên.
 */
export function useRoom<V = any>(opts: { code: string; token?: string | null; enabled?: boolean; onLost?: (err: ApiError) => void }) {
  const { code, token = null, enabled = true } = opts;
  const [data, setData] = useState<RoomPayload<V> | null>(null);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const version = useRef<number | null>(null);
  const last = useRef(0);
  const live = useRef(false);
  const busy = useRef(false);
  const again = useRef(false);
  const lostRef = useRef(opts.onLost);
  useEffect(() => { lostRef.current = opts.onLost; });

  const apply = useCallback((p: RoomPayload<V>) => {
    if (version.current !== null && p.version < version.current) return; // phản hồi cũ đến muộn
    version.current = p.version;
    setData(p);
  }, []);

  // Một lần tải; nếu đang tải dở thì đánh dấu để tải thêm một lần sau đó.
  const refresh = useCallback(async () => {
    if (!enabled) return;
    if (busy.current) { again.current = true; return; }
    busy.current = true;
    try {
      do {
        again.current = false;
        last.current = Date.now();
        try {
          const q = version.current === null ? "" : `?since=${version.current}`;
          const res = await api<any>(`/api/rooms/${code}/view${q}`, { token });
          if (!res.unchanged) apply(res);
          setConnected(true);
          setError(null);
        } catch (e) {
          const err = e as ApiError;
          if (err.status === 401 || err.status === 403 || err.status === 404) { lostRef.current?.(err); setError(err.message); return; }
          setConnected(false);
        }
      } while (again.current);
    } finally {
      busy.current = false;
    }
  }, [code, token, enabled, apply]);

  /** Gửi thao tác; trả về toàn bộ payload mới (view + result). */
  const run = useCallback(async (name: string, args: Record<string, unknown> = {}): Promise<RoomPayload<V> & { result: unknown }> => {
    const res = await api<any>(`/api/rooms/${code}/action`, { body: { name, args }, token });
    apply(res);
    return res;
  }, [code, token, apply]);
  const act = useCallback(async <R = unknown>(name: string, args: Record<string, unknown> = {}): Promise<R> => (await run(name, args)).result as R, [run]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const onWake = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("online", onWake);
    window.addEventListener("focus", onWake);
    const t = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const wait = live.current ? HEARTBEAT_MS : OFFLINE_POLL_MS;
      if (Date.now() - last.current >= wait) void refresh();
    }, 2_000);
    return () => {
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("online", onWake);
      window.removeEventListener("focus", onWake);
      window.clearInterval(t);
    };
  }, [enabled, refresh]);

  // Realtime: nghe tín hiệu version của phòng.
  const roomId = data?.roomId;
  useEffect(() => {
    if (!enabled || !roomId) return;
    const client = supabaseBrowser();
    const channel = client
      .channel(`room-signal-${roomId}-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "room_signals", filter: `room_id=eq.${roomId}` }, (payload: any) => {
        const v = payload.new?.version;
        if (typeof v !== "number" || v !== version.current) void refresh();
      })
      .subscribe((status: string) => {
        live.current = status === "SUBSCRIBED";
        if (live.current) void refresh();
      });
    return () => { live.current = false; void client.removeChannel(channel); };
  }, [enabled, roomId, refresh]);

  return { data, connected, error, refresh, act, run };
}
