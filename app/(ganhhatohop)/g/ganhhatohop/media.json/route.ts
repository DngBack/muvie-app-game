import { readdir } from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-static";

/** Danh sách file nhạc có sẵn (DM được cảnh báo khi thiếu file). Rỗng = bỏ qua kiểm tra. */
export async function GET() {
  const root = path.join(process.cwd(), "public/g/ganhhatohop");
  const files: string[] = [];
  async function walk(dir: string) {
    for (const e of await readdir(path.join(root, dir), { withFileTypes: true })) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(rel); else files.push(rel);
    }
  }
  try { await walk("media"); } catch { /* không đọc được thư mục: bỏ qua */ }
  return Response.json({ ok: true, files });
}
