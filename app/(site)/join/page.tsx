import { Footer, Header } from "@/lib/ui/Brand";
import { CodeEntry, ResumeList } from "../PlayerEntry";

export const metadata = { title: "Vào phòng" };

export default async function JoinPage({ searchParams }: { searchParams: Promise<{ seat?: string }> }) {
  const { seat } = await searchParams;
  return (
    <>
      <Header />
      <main className="mx-auto flex max-w-xl flex-col items-center px-5 pt-20 text-center">
        <span className="pill">Story Gate</span>
        <h1 className="mt-5 font-display text-4xl font-bold">Nhập mã phòng</h1>
        <p className="mt-3 text-parchment-muted">Người dẫn chuyện (DM) sẽ gửi cho bạn mã 8 chữ số hoặc đường link mời.</p>
        <div className="mt-8 w-full"><CodeEntry seat={seat ?? null} /></div>
        <div className="mt-8 w-full"><ResumeList /></div>
      </main>
      <Footer />
    </>
  );
}
