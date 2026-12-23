"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client/api";
import { consoleUrl } from "@/lib/client/sessions";
import { ScenarioCard, type ScenarioCardData } from "@/lib/ui/ScenarioCard";
import type { RoomSummary } from "@/lib/server/store";

const STATUS: Record<string, { label: string; cls: string }> = {
  lobby: { label: "Đang chờ", cls: "bg-gold/10 text-gold-light" },
  playing: { label: "Đang chơi", cls: "bg-emerald-500/15 text-emerald-300" },
  ended: { label: "Đã kết thúc", cls: "bg-parchment/5 text-parchment-muted" },
};

/** Cố định múi giờ: server (UTC) và trình duyệt phải ra cùng một chuỗi, nếu không React báo lỗi hydration (#418). */
export const fmtTime = (iso: string) => new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });

export function Dashboard({ scenarios, initialRooms, isAdmin }: { scenarios: ScenarioCardData[]; initialRooms: RoomSummary[]; isAdmin: boolean }) {
  const router = useRouter();
  const [list, setList] = useState(initialRooms);
  const [tab, setTab] = useState<"open" | "ended">("open");
  const [creating, setCreating] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const titleOf = (id: string) => scenarios.find((s) => s.id === id)?.title ?? id;
  const shown = list.filter((r) => (tab === "ended") === (r.status === "ended"));

  async function reload() {
    const out = await api<{ rooms: RoomSummary[] }>("/api/rooms");
    setList(out.rooms);
  }
  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key); setError(null);
    try { await fn(); await reload(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }

  async function create(scenarioId: string) {
    setBusy("create"); setError(null);
    try {
      const out = await api<{ code: string }>("/api/rooms", { body: { scenarioId, title } });
      router.push(`/dm/rooms/${out.code}`);
    } catch (e) { setError((e as Error).message); setBusy(null); }
  }

  return (
    <div className="flex flex-col gap-14">
      <section>
        <p className="eyebrow">Bước 1</p>
        <h1 className="mt-2 font-display text-3xl font-bold sm:text-4xl">Chọn kịch bản & mở phòng</h1>
        <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {scenarios.map((s) => (
            <ScenarioCard key={s.id} s={s} action={
              creating === s.id ? (
                <form className="mt-3 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void create(s.id); }}>
                  <input className="field !py-2 text-sm" placeholder="Tên buổi chơi (không bắt buộc)" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
                  <div className="flex gap-2">
                    <button className="btn-gold flex-1 !py-2" disabled={busy === "create"}>{busy === "create" ? "Đang tạo…" : "Tạo phòng"}</button>
                    <button type="button" className="btn-quiet" onClick={() => setCreating(null)}>Hủy</button>
                  </div>
                </form>
              ) : (
                <button className="btn-gold mt-3 !py-2.5" onClick={() => { setCreating(s.id); setTitle(""); }}>Mở phòng mới</button>
              )
            } />
          ))}
        </div>
      </section>

      <section>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Bước 2</p>
            <h2 className="mt-2 font-display text-3xl font-bold">{isAdmin ? "Tất cả phòng" : "Phòng của bạn"}</h2>
          </div>
          <div className="flex rounded-xl border border-gold/20 p-1 text-sm">
            {(["open", "ended"] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)} className={`rounded-lg px-4 py-1.5 transition ${tab === t ? "bg-gold/15 text-gold-light" : "text-parchment-muted hover:text-parchment"}`}>
                {t === "open" ? "Đang mở" : "Đã lưu / kết thúc"} ({list.filter((r) => (t === "ended") === (r.status === "ended")).length})
              </button>
            ))}
          </div>
        </div>
        {error && <p className="mt-4 rounded-xl border border-crimson-light/40 bg-crimson/20 p-3 text-sm">{error}</p>}
        <div className="mt-6 flex flex-col gap-3">
          {shown.length === 0 && <p className="card p-6 text-center text-parchment-muted">{tab === "open" ? "Chưa có phòng nào đang mở." : "Chưa có phòng nào đã kết thúc."}</p>}
          {shown.map((r) => (
            <div key={r.id} className="card flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-xl font-bold tracking-wider text-gold-light">{r.code}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
                </div>
                <p className="mt-1 truncate text-sm">{r.title || titleOf(r.scenario_id)} <span className="text-parchment-muted">· {titleOf(r.scenario_id)} · {r.seats_taken} người chơi</span></p>
                <p className="text-xs text-parchment-muted/70">Tạo {fmtTime(r.created_at)}{r.ended_at ? ` · kết thúc ${fmtTime(r.ended_at)}` : ` · cập nhật ${fmtTime(r.updated_at)}`}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link className="btn-quiet" href={`/dm/rooms/${r.code}`}>Quản lý</Link>
                <Link className="btn-quiet !border-gold/50 !text-gold-light" href={consoleUrl(r.scenario_id, r.code)}>{r.status === "ended" ? "Xem lại" : "Dẫn truyện"}</Link>
                {r.status !== "ended" && (
                  <button className="btn-quiet" disabled={!!busy} onClick={() => confirm(`Kết thúc phòng ${r.code}? Phòng vẫn được lưu để xem lại.`) && run(r.id, () => api(`/api/rooms/${r.code}/action`, { body: { name: "room.end", args: {} } }))}>Kết thúc</button>
                )}
                <button className="btn-danger" disabled={!!busy} onClick={() => confirm(`Xóa vĩnh viễn phòng ${r.code} và toàn bộ dữ liệu chơi?`) && run(r.id, () => api(`/api/rooms/${r.code}`, { method: "DELETE" }))}>Xóa</button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
