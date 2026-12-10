"use client";
import BouquetGame from "@/app/_games/bouquet/BouquetGame";
import { useGameSession, type GameAs } from "@/lib/client/useGameSession";

export function BouquetClient({ code, as }: { code: string; as: GameAs }) {
  const s = useGameSession("bouquet", code, as);
  if (!s.ready) return null;
  return <BouquetGame code={code} token={s.token} onLost={s.onLost} onExit={s.onExit} />;
}
