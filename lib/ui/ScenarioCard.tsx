import type { ScenarioRow } from "../server/store";
import { Poster, Stars } from "./Brand";

export type ScenarioCardData = Pick<ScenarioRow, "id" | "title" | "tagline" | "synopsis" | "genre" | "players_label" | "players" | "duration_label" | "difficulty" | "poster_url">;

export function ScenarioCard({ s, action }: { s: ScenarioCardData; action?: React.ReactNode }) {
  return (
    <article className="group card flex flex-col overflow-hidden transition duration-300 hover:-translate-y-1.5 hover:border-gold/60 hover:gold-border-glow">
      <Poster src={s.poster_url} title={s.title} className="aspect-[4/3]" />
      <div className="-mt-10 relative flex flex-1 flex-col gap-3 p-5">
        <span className="pill self-start !px-3 !py-1 !text-[10px]">{s.genre}</span>
        <h3 className="font-display text-2xl font-bold text-parchment">{s.title}</h3>
        {s.tagline && <p className="text-sm italic text-gold-light/90">{s.tagline}</p>}
        {s.synopsis && <p className="line-clamp-3 text-sm text-parchment-muted">{s.synopsis}</p>}
        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 text-xs text-parchment-muted">
          <span>👥 {s.players_label ?? `${s.players} người`}</span>
          {s.duration_label && <span>⏳ {s.duration_label}</span>}
          <Stars value={s.difficulty} />
        </div>
        {action}
      </div>
    </article>
  );
}
