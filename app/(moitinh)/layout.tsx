import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro, Charm, Tiny5 } from "next/font/google";
import "@/app/_games/moitinh/globals.css";

const sans = Be_Vietnam_Pro({ subsets: ["vietnamese", "latin"], weight: ["400", "600", "700", "800", "900"], variable: "--font-mt-sans", display: "swap" });
// Chữ hệ thống / dòng lệnh / "Đang tải…": pixel thật, gợi màn hình game đời đầu (Tiny5 có đủ dấu tiếng Việt).
// Bảng font của next/font chưa liệt kê subset "vietnamese" cho Tiny5; file CSS vẫn kèm đủ khối unicode-range tiếng Việt (kiểm tra sau build).
const pixel = Tiny5({ subsets: ["latin"], weight: "400", variable: "--font-mt-pixel", display: "swap" });
// Logo kết cục: thư pháp mềm, hợp với "Mối Tình" hơn các kiểu chữ dày.
// preload: false — chỉ dùng ở màn kết cục, không tải sẵn trên mọi trang. Chỉ khai báo weight 400 vì .brush-title không đặt độ đậm.
const brush = Charm({ subsets: ["vietnamese", "latin"], weight: "400", variable: "--font-mt-brush", display: "swap", preload: false });

export const metadata: Metadata = {
  title: "Mối Tình Thiên Niên Kỷ — Thiên Hy Niên 2.0",
  description: "Ứng dụng đồng hành cho kịch bản 《Mối Tình Thiên Niên Kỷ》.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, viewportFit: "cover", themeColor: "#0b0f1c" };

export default function MoitinhLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" className={`${sans.variable} ${pixel.variable} ${brush.variable}`}>
      <body>{children}</body>
    </html>
  );
}
