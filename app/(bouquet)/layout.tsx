import type { Metadata, Viewport } from "next";
import "@/app/_games/bouquet/globals.css";
import "@/app/_games/bouquet/mobile.css";

export const metadata: Metadata = {
  title: "Muvie · Mười Năm Tựa Một Bó Hoa",
  description: "Không gian trải nghiệm dành cho DM và sáu người chơi tại Muvie.",
  icons: { icon: "/g/bouquet/favicon.svg" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function BouquetLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <head>
        {/* eslint-disable-next-line @next/next/no-css-tags */}
        <link rel="stylesheet" href="/g/bouquet/fonts/fonts.css" />
      </head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
