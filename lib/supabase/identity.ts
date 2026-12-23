/**
 * Xác định người đăng nhập từ cookie Supabase, dùng chung cho proxy.ts và lib/server/auth.ts.
 *
 * Đường nhanh: getClaims() kiểm chữ ký JWT (ES256) tại chỗ, không gọi mạng.
 * Nếu getClaims báo LỖI (vd. tải khóa công khai JWKS bị rớt mạng lúc instance mới khởi động) thì hỏi thẳng Supabase Auth bằng
 * getUser() thay vì coi DM như chưa đăng nhập (trước đây gây 401 / bị đưa về trang đăng nhập thỉnh thoảng).
 * "Chưa có phiên" (không lỗi, không claims) thì trả null ngay, không tốn thêm lời gọi mạng.
 */
export interface Identity {
  id: string;
  email: string | null;
}

/** Phần tối thiểu của supabase.auth mà hàm này dùng (để dễ test bằng bản giả). */
export interface AuthLike {
  auth: {
    getClaims(): Promise<{ data: { claims?: { sub?: string; email?: unknown } | null } | null; error?: unknown }>;
    getUser(): Promise<{ data: { user: { id: string; email?: string | null } | null } }>;
  };
}

export async function currentIdentity(supabase: AuthLike): Promise<Identity | null> {
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (claims?.sub) return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : null };
  if (!error) return null; // không có phiên
  const { data: u } = await supabase.auth.getUser();
  return u.user ? { id: u.user.id, email: u.user.email ?? null } : null;
}
