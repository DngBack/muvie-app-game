"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { ApiError } from "./api";
import { dropSession, getSession } from "./sessions";

export type GameAs = "play" | "dm";

/**
 * Xác định ai đang mở trang game:
 * - play: lấy token thiết bị đã lưu cho phòng này; chưa có → về màn chọn vai.
 * - dm:   dùng cookie đăng nhập DM (token = null).
 * onLost điều hướng về đúng chỗ để đăng nhập / chọn vai lại.
 */
export function useGameSession(scenarioId: string, code: string, as: GameAs) {
  const router = useRouter();
  const [state, setState] = useState<{ ready: boolean; token: string | null; seat: string | null }>({ ready: false, token: null, seat: null });

  useEffect(() => {
    if (as === "dm") { setState({ ready: true, token: null, seat: null }); return; }
    const s = getSession(code);
    if (!s) { router.replace(`/join/${code}`); return; }
    if (s.scenarioId !== scenarioId) { router.replace(`/g/${s.scenarioId}/${code}/play`); return; }
    setState({ ready: true, token: s.token, seat: s.seat });
  }, [as, code, scenarioId, router]);

  const onLost = useCallback((err: ApiError) => {
    if (as === "dm") {
      if (err.status === 401) window.location.replace(`/dm/login?next=${encodeURIComponent(location.pathname)}`);
      else if (err.status === 404) window.location.replace("/dm");
      return;
    }
    if (err.code === "SEAT_LOST") {
      const seat = getSession(code)?.seat;
      dropSession(code);
      window.location.replace(`/join/${code}?lost=1${seat ? `&seat=${encodeURIComponent(seat)}` : ""}`);
    } else if (err.status === 404) {
      dropSession(code);
      window.location.replace(`/join/${code}`);
    }
  }, [as, code]);

  const onExit = useCallback(() => {
    // Giữ phiên trên máy để có thể vào lại từ trang chủ.
    window.location.assign(as === "dm" ? `/dm/rooms/${code}` : "/");
  }, [as, code]);

  return { ...state, onLost, onExit };
}
