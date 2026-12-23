import "server-only";
import { cache } from "react";
import { supabaseServer } from "../supabase/server";
import { supabaseStore } from "./supabaseStore";
import type { Profile } from "./store";

export interface DmSession {
  email: string | null;
  profile: Profile | null; // null = đã đăng nhập nhưng không phải tài khoản DM
}

/** DM đang đăng nhập (theo cookie), hoặc null. Gọi nhiều lần trong một request chỉ tốn một lần. */
export const getDmSession = cache(async (): Promise<DmSession | null> => {
  const supabase = await supabaseServer();
  // Kiểm chữ ký JWT tại chỗ (không gọi mạng tới Supabase Auth); quyền DM vẫn kiểm ở DB qua profiles.active.
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  const profile = await supabaseStore.profile(claims.sub);
  return { email: (claims.email as string | undefined) ?? null, profile: profile?.active ? profile : null };
});

export async function getDm(): Promise<Profile | null> {
  return (await getDmSession())?.profile ?? null;
}
