"use client";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "../supabase/browser";

export function LogoutButton() {
  const router = useRouter();
  return (
    <button
      className="btn-quiet"
      onClick={async () => { await supabaseBrowser().auth.signOut(); router.replace("/dm/login"); router.refresh(); }}
    >Đăng xuất</button>
  );
}
