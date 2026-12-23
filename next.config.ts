import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: { globalNotFound: true },
  // Ảnh nền DM tải lên (bouquet) gửi qua JSON; nới giới hạn body của route handler là không cần — dưới 1 MB.
  poweredByHeader: false,
  // Trang HTML tĩnh của Gánh hát được đọc bằng fs lúc chạy → phải đóng gói kèm khi deploy.
  outputFileTracingIncludes: {
    "/g/ganhhatohop/**": ["./lib/scenarios/ganhhatohop/pages/*.html"],
  },
  // Tài nguyên tĩnh trong /public: mặc định Vercel bắt trình duyệt hỏi lại server mỗi lần (max-age=0). Cho giữ 1 ngày,
  // đã cũ thì vẫn hiện ngay và làm mới ngầm (stale-while-revalidate). Tên file không có hash nên không để lâu hơn.
  async headers() {
    const media = "public, max-age=86400, stale-while-revalidate=604800";
    const code = "public, max-age=300, stale-while-revalidate=86400"; // css/js của Gánh hát: có thể sửa, nên ngắn hơn
    return [
      ...["/brand/:path*", "/posters/:path*", "/g/bouquet/audio/:path*", "/g/bouquet/story/:path*", "/g/bouquet/avatars/:path*", "/g/bouquet/fonts/:path*", "/g/bouquet/favicon.svg", "/g/ganhhatohop/img/:path*"]
        .map((source) => ({ source, headers: [{ key: "Cache-Control", value: media }] })),
      ...["/g/ganhhatohop/css/:path*", "/g/ganhhatohop/js/:path*"].map((source) => ({ source, headers: [{ key: "Cache-Control", value: code }] })),
    ];
  },
};

export default nextConfig;
