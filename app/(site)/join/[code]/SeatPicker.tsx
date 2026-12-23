"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/client/api";
import { dropSession, getSession, playUrl, saveSession, type PlayerSession } from "@/lib/client/sessions";
import { Header, Poster } from "@/lib/ui/Brand";

interface SeatInfo { id: string; name: string; subtitle?: string; avatar?: string; color?: string; taken: boolean; claimed: boolean; online: boolean; playerName: string | null }
interface RoomInfo { code: string; title: string | null; status: "lobby" | "playing" | "ended"; scenario: { id: string; title: string; poster: string | null; tagline: string | null }; seats: SeatInfo[] }

export function SeatPicker({ code, lost, preselect }: { code: string; lost: boolean; preselect: string | null }) {
  const router = useRouter();
  const [info, setInfo] = useState<RoomInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mine, setMine] = useState<PlayerSession | null>(null);
  const [pick, setPick] = useState<string | null>(preselect);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(lost ? "Thiết bị này không còn giữ vai trước đó (DM đã giải phóng hoặc vai đã được nhận ở máy khác). Hãy chọn lại nhân vật." : null);

  const load = useCallback(async () => {
    try { setInfo(await api<RoomInfo & { ok: true }>(`/api/rooms/${code}`)); setLoadError(null); }
    catch (e) { setLoadError((e as Error).message); }
  }, [code]);

  useEffect(() => {
    const s = getSession(code);
    if (lost && s) dropSession(code);
    else if (s) { setMine(s); setName(s.name); }
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 5000);
    return () => clearInterval(t);
  }, [code, lost, load]);

  const seat = info?.seats.find((s) => s.id === pick) ?? null;

  async function join() {
    if (!seat || !info) return;
    setBusy(true); setError(null);
    try {
      const out = await api<{ token: string; seat: string; scenarioId: string }>(`/api/rooms/${code}/join`, { body: { seat: seat.id, name, token: mine?.token ?? null } });
      saveSession({ code, token: out.token, seat: out.seat, scenarioId: out.scenarioId, name: name.trim() });
      router.push(playUrl(out.scenarioId, code));
    } catch (e) {
      setError((e as ApiError).message);
      void load();
    } finally { setBusy(false); }
  }

  if (loadError && !info) {
    return (
      <>
        <Header />
        <main className="mx-auto max-w-lg px-5 pt-24 text-center">
          <h1 className="font-display text-3xl font-bold">Không vào được phòng {code}</h1>
          <p className="mt-3 text-parchment-muted">{loadError}</p>
          <Link href="/join" className="btn-ghost mt-8">Nhập mã khác</Link>
        </main>
      </>
    );
  }
  if (!info) return <><Header /><p className="pt-32 text-center text-parchment-muted">Đang mở Story Gate…</p></>;

  const mySeat = mine ? info.seats.find((s) => s.id === mine.seat && s.taken) : null;

  return (
    <>
      <Header />
      <main className="mx-auto max-w-5xl px-5 pb-24">
        <section className="relative mt-8 overflow-hidden rounded-3xl border border-gold/15">
          <Poster src={info.scenario.poster} title={info.scenario.title} className="h-48 sm:h-64" eager />
          <div className="absolute inset-x-0 bottom-0 p-6">
            <p className="eyebrow">Phòng {info.code}{info.status === "ended" ? " · đã kết thúc" : ""}</p>
            <h1 className="mt-1 font-display text-3xl font-bold sm:text-4xl">{info.title || info.scenario.title}</h1>
            {info.scenario.tagline && <p className="mt-1 text-sm italic text-gold-light/90">{info.scenario.tagline}</p>}
          </div>
        </section>

        {mySeat && (
          <div className="glass-panel gold-border-glow mt-6 flex flex-col items-center justify-between gap-4 rounded-2xl p-5 sm:flex-row">
            <p>Máy này đang giữ vai <b className="text-gold-light">{mySeat.name}</b> ({mine!.name}).</p>
            <Link href={playUrl(info.scenario.id, code)} className="btn-gold">Tiếp tục chơi</Link>
          </div>
        )}

        <h2 className="mt-10 font-display text-2xl font-bold">Chọn nhân vật của bạn</h2>
        <p className="mt-1 text-sm text-parchment-muted">Đã nhận vai rồi mà bị văng ra hoặc đổi máy? Chọn lại đúng vai của mình để vào tiếp.</p>

        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {info.seats.map((s) => {
            const blocked = s.online && s.id !== mine?.seat;
            const closed = info.status === "ended" && !s.taken;
            const active = pick === s.id;
            return (
              <button
                key={s.id}
                disabled={blocked || closed}
                onClick={() => { setPick(s.id); setError(null); if (s.playerName) setName(s.playerName); }}
                className={`card group relative flex flex-col items-center gap-2 p-4 text-center transition hover:-translate-y-1 hover:border-gold/60 disabled:pointer-events-none disabled:opacity-45 ${active ? "!border-gold gold-border-glow" : ""}`}
              >
                {s.avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={s.avatar} alt="" className="h-20 w-20 rounded-full border border-gold/30 object-cover" style={s.color ? { borderColor: s.color } : undefined} />
                ) : (
                  <span className="flex h-20 w-20 items-center justify-center rounded-full border border-gold/30 bg-obsidian-light font-display text-2xl text-gold-light" style={s.color ? { borderColor: s.color } : undefined}>{s.name.slice(0, 1)}</span>
                )}
                <span className="font-display text-lg font-semibold">{s.name}</span>
                {s.subtitle && <span className="line-clamp-2 text-xs text-parchment-muted">{s.subtitle}</span>}
                <span className={`mt-1 rounded-full px-2.5 py-0.5 text-[11px] ${s.online ? "bg-emerald-500/15 text-emerald-300" : s.taken ? "bg-gold/10 text-gold-light" : "bg-parchment/5 text-parchment-muted"}`}>
                  {s.online ? `● ${s.playerName} đang chơi` : s.taken ? `${s.playerName} · vào lại` : "Còn trống"}
                </span>
              </button>
            );
          })}
        </div>

        {seat && (
          <form
            className="glass-panel gold-border-glow sticky bottom-4 mt-8 flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center"
            onSubmit={(e) => { e.preventDefault(); void join(); }}
          >
            <p className="shrink-0 text-sm">Vai: <b className="text-gold-light">{seat.name}</b></p>
            <input className="field flex-1" placeholder="Tên của bạn" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            <button className="btn-gold" disabled={busy || !name.trim()}>{busy ? "Đang vào…" : seat.taken ? "Vào lại" : "Nhận vai"}</button>
          </form>
        )}
        {error && <p className="mt-4 rounded-xl border border-crimson-light/40 bg-crimson/20 p-4 text-sm">{error}</p>}
      </main>
    </>
  );
}
