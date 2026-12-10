import { redirect } from "next/navigation";
import { getDmSession } from "@/lib/server/auth";
import { rooms } from "@/lib/server/api";
import { supabaseStore } from "@/lib/server/supabaseStore";
import { Footer, Header } from "@/lib/ui/Brand";
import { LogoutButton } from "@/lib/ui/LogoutButton";
import { Dashboard } from "./Dashboard";

export const metadata = { title: "Bàn của DM" };
export const dynamic = "force-dynamic";

export default async function DmHome() {
  const session = await getDmSession();
  if (!session) redirect("/dm/login");
  if (!session.profile) {
    return (
      <>
        <Header right={<LogoutButton />} />
        <main className="mx-auto max-w-lg px-5 pt-24 text-center">
          <h1 className="font-display text-3xl font-bold">Tài khoản chưa được cấp quyền DM</h1>
          <p className="mt-3 text-parchment-muted">{session.email} đã đăng nhập nhưng chưa có (hoặc đã bị khóa) quyền người dẫn chuyện. Liên hệ quản trị viên.</p>
        </main>
      </>
    );
  }
  let scenarios: Awaited<ReturnType<typeof supabaseStore.scenarios>> = [];
  let list: Awaited<ReturnType<typeof rooms.listRooms>> = [];
  let error: string | null = null;
  try {
    [scenarios, list] = await Promise.all([supabaseStore.scenarios(), rooms.listRooms(session.profile)]);
  } catch (e) {
    console.error(e);
    error = "Không tải được dữ liệu. Kiểm tra đã chạy supabase/migrations/0001_platform.sql chưa.";
  }
  return (
    <>
      <Header right={<><span className="hidden text-sm text-parchment-muted sm:inline">{session.profile.display_name}{session.profile.role === "admin" ? " · admin" : ""}</span><LogoutButton /></>} />
      <main className="mx-auto max-w-6xl px-5 pt-10">
        {error && <p className="card mb-6 p-5 text-parchment-muted">{error}</p>}
        <Dashboard scenarios={scenarios} initialRooms={list} isAdmin={session.profile.role === "admin"} />
      </main>
      <Footer />
    </>
  );
}
