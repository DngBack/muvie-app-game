'use client';
/**
 * Cầu nối giữa giao diện Mối Tình Thiên Niên Kỷ (bản cũ đọc/ghi Supabase trực tiếp) và API phòng của nền tảng.
 * Thay thế: lib/dmApi (DmApi), lib/useRoomSync (đồng bộ phòng), lib/check (chấm đáp án), lib/keys (khóa thiết bị).
 */
import { useCallback, useMemo, useState } from 'react';
import { api, type ApiError } from '@/lib/client/api';
import { useRoom } from '@/lib/client/useRoom';
import { normStage, type Ending, type PlayerRow, type Progress, type Room, type Stage } from './types';

export interface RoomPatch { stage?: Stage; ending?: Ending | null; script_step?: number; closed_at?: string | null; name?: string | null }

export interface DmApi {
  updateRoom: (patch: RoomPatch) => Promise<string | null>;
  release: (slot: number) => Promise<string | null>;
  setProgress: (slot: number, progress: Progress) => Promise<string | null>;
  deleteRoom: () => Promise<string | null>;
}

interface MoitinhView { room: Room; players: PlayerRow[]; me: string | null }

/** Đồng bộ phòng qua API nền tảng; giữ giao diện giống useRoomSync cũ (có setRoom để cập nhật lạc quan). */
export function useMoitinhRoom(code: string, token: string | null, onLost: (e: ApiError) => void) {
  const sync = useRoom<MoitinhView>({ code, token, onLost });
  const [optimistic, setOptimistic] = useState<{ version: number; room: Room } | null>(null);
  const version = sync.data?.version ?? -1;
  const room = useMemo<Room | null>(() => {
    if (optimistic && optimistic.version === version) return optimistic.room;
    const r = sync.data?.view.room;
    return r ? { ...r, stage: normStage(r.stage) } : null;
  }, [sync.data, optimistic, version]);
  const players = useMemo(() => (sync.data?.view.players ?? []) as PlayerRow[], [sync.data]);
  const setRoom = useCallback((r: Room) => setOptimistic({ version, room: r }), [version]);

  const dmApi = useMemo<DmApi>(() => {
    const wrap = async (fn: () => Promise<unknown>) => { try { await fn(); return null; } catch (e) { return (e as Error).message; } };
    return {
      updateRoom: (patch) => wrap(() => sync.run('update_room', { patch })),
      release: (slot) => wrap(() => sync.run('room.release', { seat: String(slot) })),
      setProgress: (slot, progress) => wrap(() => sync.run('set_progress', { slot, progress })),
      deleteRoom: () => wrap(() => api(`/api/rooms/${code}`, { method: 'DELETE' })),
    };
  }, [sync, code]);

  return {
    room, players, setRoom,
    connected: sync.connected,
    loaded: !!sync.data || !!sync.error,
    error: sync.error,
    refresh: sync.refresh,
    run: sync.run,
    dmApi,
    me: sync.data?.view.me ?? null,
  };
}

// ---------------- Chấm đáp án (đáp án chỉ nằm trên server) ----------------
export type CheckPayload =
  | { kind: 'l1' | 'l2'; slot: number; answer: string }
  | { kind: 'sec'; slot: number; q: number; answer: string }
  | { kind: 'head' | 'weapon'; answer: string };

let checkCtx: { code: string; token: string | null } | null = null;
export function setCheckContext(ctx: { code: string; token: string | null } | null) { checkCtx = ctx; }

export async function checkAnswer(p: CheckPayload): Promise<{ ok: boolean; used?: boolean }> {
  if (!checkCtx) throw new Error('Chưa vào phòng.');
  const out = await api<{ result: { ok: boolean; used?: boolean } }>(`/api/rooms/${checkCtx.code}/action`, { body: { name: 'check', args: p }, token: checkCtx.token });
  return out.result;
}
