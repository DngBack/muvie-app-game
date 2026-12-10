"use client";
import { DmBodyClass } from "@/app/_games/moitinh/components/dm/DmBodyClass";
import { RoomConsole } from "@/app/_games/moitinh/components/dm/RoomConsole";
import { PlayerApp } from "@/app/_games/moitinh/components/player/PlayerApp";
import { useGameSession, type GameAs } from "@/lib/client/useGameSession";

export function MoitinhClient({ code, as }: { code: string; as: GameAs }) {
  const s = useGameSession("moitinh", code, as);
  if (!s.ready) return null;
  if (as === "dm") {
    return (
      <>
        <DmBodyClass />
        <div className="min-h-[100dvh] bg-white text-[var(--dm-ink)]">
          <RoomConsole code={code} onLost={s.onLost} />
        </div>
      </>
    );
  }
  return <PlayerApp code={code} token={s.token!} seat={s.seat!} onLost={s.onLost} onExit={s.onExit} />;
}
