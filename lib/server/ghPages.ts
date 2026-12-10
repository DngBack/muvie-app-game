import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";

const DIR = path.join(process.cwd(), "lib/scenarios/ganhhatohop/pages");
const cache = new Map<string, string>();

export interface MuvieBoot {
  code?: string;
  as?: "dm" | "player" | "public";
  exitUrl?: string;
}

/** Trả trang HTML tĩnh của Gánh hát ô hợp kèm thông tin phiên từ nền tảng. */
export async function ghPage(file: "dm" | "play" | "help" | "print", boot: MuvieBoot, realtime = false) {
  let html = cache.get(file);
  if (!html) {
    html = await readFile(path.join(DIR, `${file}.html`), "utf8");
    if (process.env.NODE_ENV === "production") cache.set(file, html);
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  const attr = (s: string) => s.replace(/[&"<>]/g, (c) => `&#${c.charCodeAt(0)};`);
  const head = [
    `<base href="/g/ganhhatohop/">`,
    realtime ? `<meta name="supabase-url" content="${attr(url)}"><meta name="supabase-anon-key" content="${attr(key)}">` : "",
    `<script>window.MUVIE=${JSON.stringify(boot).replace(/</g, "\\u003c")}</script>`,
    realtime ? `<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>` : "",
  ].join("");
  html = html.replace("<head>", `<head>${head}`);
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "SAMEORIGIN" } });
}
