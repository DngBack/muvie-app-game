"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { dropSession, listSessions, playUrl, type PlayerSession } from "@/lib/client/sessions";

export function CodeEntry({ seat }: { seat?: string | null }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const clean = code.replace(/\D/g, "").slice(0, 8);
  return (
    <form
      className="glass-panel gold-border-glow flex flex-col gap-3 rounded-2xl p-3 sm:flex-row"
      onSubmit={(e) => { e.preventDefault(); if (clean.length === 8) router.push(`/join/${clean}${seat ? `?seat=${encodeURIComponent(seat)}` : ""}`); }}
    >
      <input
        className="field flex-1 text-center font-display text-2xl tracking-[0.35em] sm:text-left"
        inputMode="numeric" autoComplete="off" placeholder="Mã phòng" aria-label="Mã phòng 8 chữ số"
        value={clean} onChange={(e) => setCode(e.target.value)}
      />
      <button className="btn-gold" disabled={clean.length !== 8}>Vào phòng</button>
    </form>
  );
}

/** Các phòng máy này đã tham gia — bấm để vào lại khi lỡ đóng tab / văng ra. */
export function ResumeList() {
  const [items, setItems] = useState<PlayerSession[]>([]);
  useEffect(() => setItems(listSessions().slice(0, 6)), []);
  if (!items.length) return null;
  return (
    <div className="text-left">
      <p className="eyebrow mb-3 text-center">Vào lại phòng đang chơi</p>
      <div className="flex flex-wrap justify-center gap-2">
        {items.map((s) => (
          <span key={s.code} className="group flex items-center overflow-hidden rounded-full border border-gold/30 bg-obsidian-card/80">
            <Link href={playUrl(s.scenarioId, s.code)} className="px-4 py-2 text-sm hover:text-gold-light">
              <b className="font-display tracking-wider">{s.code}</b> · {s.name}
            </Link>
            <button
              title="Quên phòng này trên máy"
              className="border-l border-gold/20 px-3 py-2 text-parchment-muted hover:bg-crimson/30 hover:text-parchment"
              onClick={() => { dropSession(s.code); setItems(listSessions().slice(0, 6)); }}
            >×</button>
          </span>
        ))}
      </div>
    </div>
  );
}
