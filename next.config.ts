import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: { globalNotFound: true },
  // Ảnh nền DM tải lên (bouquet) gửi qua JSON; nới giới hạn body của route handler là không cần — dưới 1 MB.
  poweredByHeader: false,
  // Trang HTML tĩnh của Gánh hát được đọc bằng fs lúc chạy → phải đóng gói kèm khi deploy.
  outputFileTracingIncludes: {
    "/g/ganhhatohop/**": ["./lib/scenarios/ganhhatohop/pages/*.html"],
  },
};

export default nextConfig;
