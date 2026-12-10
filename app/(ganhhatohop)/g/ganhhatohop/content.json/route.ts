import content from "@/lib/scenarios/ganhhatohop/game.json";

export const dynamic = "force-static";

/** Nội dung kịch bản cho giao diện tĩnh (giống /content.json của bản cũ). */
export function GET() {
  return Response.json(content, { headers: { "Cache-Control": "public, max-age=300" } });
}
