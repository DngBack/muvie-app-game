"use client";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { Header } from "@/lib/ui/Brand";

export function LoginForm({ next }: { next: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setOpening(false);
    try {
      const { error } = await supabaseBrowser().auth.signInWithPassword({ email: email.trim(), password });
      if (error) {
        setBusy(false);
        setError(error.message.includes("Invalid login") ? "Email hoặc mật khẩu không đúng." : error.message);
        return;
      }
      setOpening(true);
      // Tải hẳn trang mới để server đọc cookie phiên vừa tạo.
      window.location.assign(next);
    } catch {
      setBusy(false);
      setError("Không kết nối được máy chủ đăng nhập. Kiểm tra mạng rồi thử lại.");
    }
  }

  return (
    <>
      <Header />
      <main className="mx-auto flex max-w-md flex-col px-5 pt-20">
        <span className="pill self-center">Người dẫn chuyện</span>
        <h1 className="mt-5 text-center font-display text-4xl font-bold">Đăng nhập <span className="gold-gradient-text">DM</span></h1>
        <p className="mt-3 text-center text-sm text-parchment-muted">Tài khoản DM do quản trị viên cấp. Phiên đăng nhập được ghi nhớ trên máy này.</p>
        <form onSubmit={submit} className="glass-panel gold-border-glow mt-8 flex flex-col gap-4 rounded-2xl p-6">
          <label className="flex flex-col gap-1.5 text-sm">Email
            <input className="field" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">Mật khẩu
            <input className="field" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <p className="rounded-lg border border-crimson-light/40 bg-crimson/20 p-3 text-sm">{error}</p>}
          <button className="btn-gold mt-2" disabled={busy}>{opening ? "Đang mở bàn DM…" : busy ? "Đang đăng nhập…" : "Đăng nhập"}</button>
        </form>
      </main>
    </>
  );
}
