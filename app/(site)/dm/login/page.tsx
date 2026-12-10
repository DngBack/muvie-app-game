import { LoginForm } from "./LoginForm";

export const metadata = { title: "Đăng nhập DM" };

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const safe = next && next.startsWith("/") && !next.startsWith("//") ? next : "/dm";
  return <LoginForm next={safe} />;
}
