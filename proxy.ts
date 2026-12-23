import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { currentIdentity } from "@/lib/supabase/identity";

/** Làm mới phiên đăng nhập DM (cookie Supabase) trước khi vào trang DM / API. */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });
  // getClaims kiểm chữ ký JWT ngay trên server (khóa công khai ES256, có cache) thay vì gọi mạng tới Supabase Auth như getUser;
  // vẫn tự làm mới phiên khi token hết hạn. Quyền DM (profiles.active) được kiểm riêng ở lib/server/auth.ts.
  const who = await currentIdentity(supabase);
  const path = request.nextUrl.pathname;
  const dmPage = (path.startsWith("/dm") && !path.startsWith("/dm/login")) || /^\/g\/[^/]+\/[^/]+\/dm\/?$/.test(path);
  if (!who && dmPage) {
    const url = request.nextUrl.clone();
    url.pathname = "/dm/login";
    url.search = `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  // Chỉ trang DM. API tự làm mới cookie trong route handler; người chơi không cần phiên.
  // Gồm cả bảng điều khiển game của DM (/g/<kịch bản>/<mã>/dm) để phiên không hết hạn giữa buổi.
  matcher: ["/dm/:path*", "/g/:scenario/:code/dm"],
};
