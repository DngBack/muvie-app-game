#!/usr/bin/env node
/**
 * Tạo (hoặc cập nhật) tài khoản DM — không có trang tự đăng ký.
 *
 *   npm run create-dm -- <email> <mật khẩu> "<Tên hiển thị>" [--admin]
 *   npm run create-dm -- <email> --disable        # khóa quyền DM
 *
 * Cần SUPABASE_URL (hoặc NEXT_PUBLIC_SUPABASE_URL) và SUPABASE_SERVICE_ROLE_KEY trong .env.local.
 */
import { createClient } from "@supabase/supabase-js";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const [email, password, displayName] = args.filter((a) => !a.startsWith("--"));

if (!email || (!password && !flags.has("--disable"))) {
  console.error('Cách dùng: npm run create-dm -- <email> <mật khẩu> "<Tên hiển thị>" [--admin]');
  console.error("           npm run create-dm -- <email> --disable");
  process.exit(1);
}
if (password && password.length < 8) { console.error("Mật khẩu cần ít nhất 8 ký tự."); process.exit(1); }

const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("Thiếu SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY (đặt trong .env.local)."); process.exit(1); }
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

async function findUser(mail) {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = data.users.find((u) => u.email?.toLowerCase() === mail.toLowerCase());
    if (hit) return hit;
    if (data.users.length < 200) return null;
  }
  return null;
}

let user = await findUser(email);
if (flags.has("--disable")) {
  if (!user) { console.error("Không tìm thấy tài khoản."); process.exit(1); }
  const { error } = await admin.from("profiles").update({ active: false }).eq("id", user.id);
  if (error) throw error;
  console.log(`Đã khóa quyền DM của ${email}.`);
  process.exit(0);
}

if (user) {
  const { error } = await admin.auth.admin.updateUserById(user.id, { password, email_confirm: true });
  if (error) throw error;
  console.log(`Tài khoản đã tồn tại — đã đặt lại mật khẩu.`);
} else {
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  user = data.user;
  console.log(`Đã tạo tài khoản ${email}.`);
}

const { error } = await admin.from("profiles").upsert({
  id: user.id,
  display_name: displayName || email.split("@")[0],
  role: flags.has("--admin") ? "admin" : "dm",
  active: true,
});
if (error) {
  if (error.code === "PGRST205" || error.code === "42P01") console.error("Chưa có bảng profiles — hãy chạy supabase/migrations/0001_platform.sql trước.");
  throw error;
}
console.log(`Quyền: ${flags.has("--admin") ? "admin (thấy mọi phòng)" : "dm"} · đăng nhập tại /dm/login`);
