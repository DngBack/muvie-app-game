import type { Metadata } from "next";
import Link from "next/link";
import "./(site)/globals.css";

export const metadata: Metadata = { title: "Không tìm thấy · MUVIE" };

export default function GlobalNotFound() {
  return (
    <html lang="vi">
      <body className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="pill">404</p>
        <h1 className="font-display text-4xl font-bold">Cánh cổng này không dẫn tới đâu</h1>
        <Link href="/" className="btn-gold">Về trang chủ</Link>
      </body>
    </html>
  );
}
