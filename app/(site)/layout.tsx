import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro, Playfair_Display } from "next/font/google";
import "./globals.css";

const vietnam = Be_Vietnam_Pro({ subsets: ["latin", "vietnamese"], weight: ["300", "400", "500", "600", "700"], variable: "--font-vietnam", display: "swap" });
const playfair = Playfair_Display({ subsets: ["latin", "vietnamese"], weight: ["500", "600", "700", "800"], variable: "--font-playfair", display: "swap" });

export const metadata: Metadata = {
  title: { default: "MUVIE MULTIVERSE — Kịch Bản Sát", template: "%s · MUVIE" },
  description: "One Life. Many Lives. Nền tảng chơi kịch bản nhập vai cùng người dẫn chuyện.",
  icons: { icon: "/brand/logo-muvie.jpg" },
};
export const viewport: Viewport = { themeColor: "#09080d", width: "device-width", initialScale: 1 };

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" className={`${vietnam.variable} ${playfair.variable}`}>
      <body>{children}</body>
    </html>
  );
}
