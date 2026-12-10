import { json } from "@/lib/server/api";
import { supabaseStore } from "@/lib/server/supabaseStore";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const scenarios = await supabaseStore.scenarios();
    return json({ ok: true, database: "ok", scenarios: scenarios.map((s) => s.id) });
  } catch (e) {
    return json({ ok: false, database: "error", error: (e as Error).message }, 503);
  }
}
