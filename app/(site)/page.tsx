import Link from "next/link";
import { Footer, Header } from "@/lib/ui/Brand";
import { ScenarioCard } from "@/lib/ui/ScenarioCard";
import { supabaseStore } from "@/lib/server/supabaseStore";
import type { ScenarioRow } from "@/lib/server/store";
import { CodeEntry, ResumeList } from "./PlayerEntry";

export const dynamic = "force-dynamic";

async function loadScenarios(): Promise<{ list: ScenarioRow[]; error: boolean }> {
  try { return { list: await supabaseStore.scenarios(), error: false }; } catch (e) { console.error(e); return { list: [], error: true }; }
}

export default async function Home() {
  const { list, error } = await loadScenarios();
  return (
    <>
      <Header right={<Link href="/dm" className="btn-quiet">Khu vực DM</Link>} />
      <main>
        <section className="relative overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/hero-banner.jpg" alt="" className="absolute inset-0 h-full w-full object-cover opacity-35" />
          <div className="absolute inset-0 bg-gradient-to-b from-obsidian/40 via-obsidian/70 to-obsidian" />
          <div className="relative mx-auto flex max-w-6xl flex-col items-center px-5 pb-20 pt-20 text-center sm:pt-28">
            <span className="pill">Kịch Bản Sát</span>
            <h1 className="mt-6 font-display text-5xl font-extrabold leading-tight sm:text-7xl">
              <span className="gold-gradient-text">One Life.</span><br />Many Lives.
            </h1>
            <p className="mt-5 max-w-xl text-parchment-muted">
              Bước qua Story Gate, nhận một vai, sống một cuộc đời khác. Nhập mã phòng người dẫn chuyện gửi cho bạn để bắt đầu.
            </p>
            <div className="mt-10 w-full max-w-md"><CodeEntry /></div>
            <div className="mt-6 w-full max-w-2xl"><ResumeList /></div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5">
          <div className="mb-8 flex items-end justify-between gap-4">
            <div>
              <p className="eyebrow">Thư viện</p>
              <h2 className="mt-2 font-display text-3xl font-bold sm:text-4xl">Kịch bản đang mở</h2>
            </div>
          </div>
          {error && <p className="card p-6 text-parchment-muted">Chưa tải được danh sách kịch bản. Kiểm tra cấu hình Supabase hoặc chạy migration.</p>}
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((s) => <ScenarioCard key={s.id} s={s} />)}
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
