"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { consoleUrl } from "@/lib/client/sessions";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { Poster } from "@/lib/ui/Brand";

interface HubSeat { id: string; name: string; subtitle?: string; avatar?: string; taken: boolean; claimed: boolean; online: boolean; playerName: string | null; lastSeen: number | null }
interface Hub {
  roomId: string; code: string; title: string | null; status: "lobby" | "playing" | "ended"; version: number;
  createdAt: string; endedAt: string | null; removable: boolean;
  scenario: { id: string; title: string; poster: string | null; players: number };
  seats: HubSeat[];
}

const ago = (t: number | null) => {
  if (!t) return "";
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  return s < 60 ? `${s}s trước` : s < 3600 ? `${Math.round(s / 60)} phút trước` : `${Math.round(s / 3600)} giờ trước`;
};

export function RoomHub({ code }: { code: string }) {
  const router = useRouter();
  const [hub, setHub] = useState<Hub | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const invite = typeof window === "undefined" ? `/join/${code}` : `${location.origin}/join/${code}`;

  const load = useCallback(async () => {
    try { setHub(await api<Hub>(`/api/rooms/${code}/hub`)); setError(null); }
    catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) router.replace(`/dm/login?next=/dm/rooms/${code}`);
      else setError(err.message);
    }
  }, [code, router]);

  useEffect(() => {
    void load();
    QRCode.toDataURL(invite, { margin: 1, width: 360, color: { dark: "#09080d", light: "#f5ecd7" } }).then(setQr).catch(() => {});
    // Trạng thái online thay đổi theo thời gian (không đổi version) → hỏi lại định kỳ.
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 8000);
    return () => clearInterval(t);
  }, [load, invite]);

  const roomId = hub?.roomId;
  useEffect(() => {
    if (!roomId) return;
    const client = supabaseBrowser();
    const ch = client.channel(`hub-${roomId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "room_signals", filter: `room_id=eq.${roomId}` }, () => void load())
      .subscribe();
    return () => { void client.removeChannel(ch); };
  }, [roomId, load]);

  async function act(name: string, args: Record<string, unknown> = {}) {
    setBusy(true); setError(null);
    try { await api(`/api/rooms/${code}/action`, { body: { name, args } }); await load(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  if (!hub) return <main className="mx-auto max-w-5xl px-5 pt-24 text-center text-parchment-muted">{error ?? "Đang tải phòng…"}</main>;

  const online = hub.seats.filter((s) => s.online).length;
  const taken = hub.seats.filter((s) => s.taken).length;

  return (
    <main className="mx-auto max-w-6xl px-5 pb-24 pt-8">
      <Link href="/dm" className="text-sm text-parchment-muted hover:text-gold-light">← Bàn của DM</Link>

      <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_340px]">
        <section className="relative overflow-hidden rounded-3xl border border-gold/15">
          <Poster src={hub.scenario.poster} title={hub.scenario.title} className="h-56 sm:h-72" />
          <div className="absolute inset-x-0 bottom-0 flex flex-col gap-3 p-6 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="eyebrow">{hub.scenario.title}</p>
              <h1 className="mt-1 font-display text-3xl font-bold sm:text-4xl">{hub.title || hub.scenario.title}</h1>
              <p className="mt-1 text-sm text-parchment-muted">{taken}/{hub.seats.length} vai đã nhận · {online} đang online · {hub.status === "ended" ? "đã kết thúc" : hub.status === "playing" ? "đang chơi" : "đang chờ"}</p>
            </div>
            <Link href={consoleUrl(hub.scenario.id, hub.code)} className="btn-gold shrink-0">{hub.status === "ended" ? "Xem lại màn chơi" : "Mở bảng dẫn truyện"}</Link>
          </div>
        </section>

        <aside className="glass-panel gold-border-glow flex flex-col items-center gap-3 rounded-3xl p-5 text-center">
          <p className="eyebrow">Mời người chơi</p>
          <p className="font-display text-4xl font-bold tracking-[0.2em] gold-gradient-text">{hub.code}</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {qr && <img src={qr} alt="QR vào phòng" className="w-44 rounded-xl" />}
          <div className="flex w-full gap-2">
            <input readOnly value={invite} className="field !py-2 text-xs" onFocus={(e) => e.currentTarget.select()} />
            <button className="btn-quiet shrink-0" onClick={async () => { await navigator.clipboard.writeText(invite); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? "Đã chép" : "Chép"}</button>
          </div>
          <p className="text-xs text-parchment-muted">Người chơi mở link, chọn nhân vật và nhập tên. Bị văng ra thì mở lại link và chọn đúng vai cũ.</p>
        </aside>
      </div>

      {error && <p className="mt-6 rounded-xl border border-crimson-light/40 bg-crimson/20 p-3 text-sm">{error}</p>}

      <section className="mt-10">
        <h2 className="font-display text-2xl font-bold">Người chơi</h2>
        <p className="mt-1 text-sm text-parchment-muted">
          <b>Giải phóng</b>: giữ nguyên tiến trình của vai, chỉ cho phép một máy khác vào lại vai đó.
          {hub.removable && <> <b>Gỡ</b>: xóa người chơi khỏi vai để người khác nhận lại từ đầu.</>}
        </p>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {hub.seats.map((s) => (
            <div key={s.id} className="card flex items-center gap-3 p-3">
              <div className="relative shrink-0">
                {s.avatar
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={s.avatar} alt="" className="h-14 w-14 rounded-full border border-gold/30 object-cover" />
                  : <span className="flex h-14 w-14 items-center justify-center rounded-full border border-gold/30 bg-obsidian-light font-display text-xl text-gold-light">{s.name.slice(0, 1)}</span>}
                <span className={`absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-obsidian-card ${s.online ? "bg-emerald-400" : s.taken ? "bg-gold/60" : "bg-parchment/20"}`} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{s.name}</p>
                <p className="truncate text-xs text-parchment-muted">
                  {s.taken ? `${s.playerName} · ${s.online ? "online" : s.claimed ? `offline ${ago(s.lastSeen)}` : "đã giải phóng — chờ vào lại"}` : "Còn trống"}
                </p>
              </div>
              {s.taken && hub.status !== "ended" && (
                <div className="flex flex-col gap-1">
                  {s.claimed && <button className="btn-quiet !px-2 !py-1 !text-xs" disabled={busy} onClick={() => confirm(`Giải phóng vai ${s.name}? Máy hiện tại của ${s.playerName} sẽ bị đăng xuất khỏi vai.`) && act("room.release", { seat: s.id })}>Giải phóng</button>}
                  {hub.removable && <button className="btn-danger !px-2 !py-1 !text-xs" disabled={busy} onClick={() => confirm(`Gỡ ${s.playerName} khỏi vai ${s.name}?`) && act("room.remove", { seat: s.id })}>Gỡ</button>}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="mt-12 flex flex-wrap gap-3 border-t border-gold/10 pt-8">
        {hub.status !== "ended" && <button className="btn-ghost" disabled={busy} onClick={() => confirm("Kết thúc phòng? Dữ liệu vẫn được lưu để xem lại.") && act("room.end")}>Kết thúc phòng</button>}
        <button className="btn-danger !px-5 !py-3" disabled={busy} onClick={async () => {
          if (!confirm(`Xóa vĩnh viễn phòng ${hub.code}?`)) return;
          try { await api(`/api/rooms/${code}`, { method: "DELETE" }); router.replace("/dm"); } catch (e) { setError((e as Error).message); }
        }}>Xóa phòng</button>
      </section>
    </main>
  );
}
