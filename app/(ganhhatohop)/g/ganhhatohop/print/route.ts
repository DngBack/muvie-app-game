import { ghPage } from "@/lib/server/ghPages";

export const dynamic = "force-dynamic";

/** In QR nhân vật & thẻ quảng cáo (dùng chung cho mọi phòng). */
export async function GET() {
  return ghPage("print", { as: "public" });
}
