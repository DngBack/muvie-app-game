import { DuplicateError, type Profile, type RoomRow, type ScenarioRow, type SeatRow, type Store } from "./store";

/** Store trong bộ nhớ, mô phỏng đúng hành vi của commit_room — dùng cho test. */
export function createMemoryStore(seed: { scenarios: ScenarioRow[]; profiles: Profile[] }): Store & { rooms: Map<string, RoomRow>; seatRows: SeatRow[] } {
  const rooms = new Map<string, RoomRow>();
  const seatRows: SeatRow[] = [];
  const clone = <T>(v: T): T => structuredClone(v);
  const now = () => new Date().toISOString();
  return {
    rooms, seatRows,
    async scenarios() { return seed.scenarios.filter((s) => s.active); },
    async scenario(id) { return seed.scenarios.find((s) => s.id === id) ?? null; },
    async profile(id) { return seed.profiles.find((p) => p.id === id) ?? null; },
    async getRoom(code) { const r = [...rooms.values()].find((x) => x.code === code); return r ? clone(r) : null; },
    async insertRoom(row) {
      if ([...rooms.values()].some((x) => x.code === row.code)) throw new DuplicateError("dup");
      const r: RoomRow = { ...clone(row), id: crypto.randomUUID(), version: 0, created_at: now(), updated_at: now(), ended_at: null };
      rooms.set(r.id, r);
      return clone(r);
    },
    async getRoomWithSeats(code) {
      const r = [...rooms.values()].find((x) => x.code === code);
      return r ? { room: clone(r), seats: clone(seatRows.filter((s) => s.room_id === r.id)) } : null;
    },
    async commit(roomId, expected, state, status, seat) {
      const r = rooms.get(roomId);
      if (!r || r.version !== expected) return null;
      r.state = clone(state); r.version++; r.updated_at = now();
      r.status = status ?? r.status;
      r.ended_at = r.status === "ended" ? r.ended_at ?? now() : null;
      if (seat?.op === "claim") {
        const ex = seatRows.find((s) => s.room_id === roomId && s.seat === seat.seat);
        if (ex) Object.assign(ex, { player_name: seat.name, token_hash: seat.token_hash, last_seen: now() });
        else seatRows.push({ room_id: roomId, seat: seat.seat, player_name: seat.name, token_hash: seat.token_hash, joined_at: now(), last_seen: now() });
      } else if (seat?.op === "release") {
        const ex = seatRows.find((s) => s.room_id === roomId && s.seat === seat.seat);
        if (ex) Object.assign(ex, { token_hash: null, last_seen: null });
      } else if (seat?.op === "remove") {
        const i = seatRows.findIndex((s) => s.room_id === roomId && s.seat === seat.seat);
        if (i >= 0) seatRows.splice(i, 1);
      }
      return r.version;
    },
    async seats(roomId) { return clone(seatRows.filter((s) => s.room_id === roomId)); },
    async touchSeat(roomId, seat) {
      const ex = seatRows.find((s) => s.room_id === roomId && s.seat === seat);
      if (ex) ex.last_seen = now();
    },
    async deleteRoom(roomId) {
      rooms.delete(roomId);
      for (let i = seatRows.length - 1; i >= 0; i--) if (seatRows[i].room_id === roomId) seatRows.splice(i, 1);
    },
    async listRooms(dmId) {
      return [...rooms.values()]
        .filter((r) => !dmId || r.dm_id === dmId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map(({ state: _s, ...r }) => ({ ...r, seats_taken: seatRows.filter((s) => s.room_id === r.id).length }));
    },
  };
}
