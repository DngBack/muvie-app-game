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
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  const profile = await supabaseStore.profile(data.user.id);
  return { email: data.user.email ?? null, profile: profile?.active ? profile : null };
});

export async function getDm(): Promise<Profile | null> {
  return (await getDmSession())?.profile ?? null;
}
