import { test } from "node:test";
import assert from "node:assert/strict";
import { currentIdentity, type AuthLike } from "../lib/supabase/identity";

function fake(opts: { claims?: { sub?: string; email?: unknown } | null; error?: unknown; user?: { id: string; email?: string | null } | null }) {
  const calls = { getClaims: 0, getUser: 0 };
  const client: AuthLike = {
    auth: {
      getClaims: async () => { calls.getClaims++; return { data: opts.claims === undefined ? null : { claims: opts.claims }, error: opts.error }; },
      getUser: async () => { calls.getUser++; return { data: { user: opts.user ?? null } }; },
    },
  };
  return { client, calls };
}

test("có claims hợp lệ: dùng luôn, không gọi mạng (getUser)", async () => {
  const { client, calls } = fake({ claims: { sub: "u1", email: "a@b.c" }, user: { id: "KHÁC" } });
  assert.deepEqual(await currentIdentity(client), { id: "u1", email: "a@b.c" });
  assert.deepEqual(calls, { getClaims: 1, getUser: 0 });
});

test("claims không có email: email = null", async () => {
  const { client } = fake({ claims: { sub: "u1" } });
  assert.deepEqual(await currentIdentity(client), { id: "u1", email: null });
});

test("chưa có phiên (không lỗi, không claims): null và KHÔNG gọi getUser", async () => {
  const { client, calls } = fake({ claims: null, user: { id: "u9" } });
  assert.equal(await currentIdentity(client), null);
  assert.equal(calls.getUser, 0);
});

test("getClaims báo lỗi (vd. không tải được JWKS): quay về getUser, DM vẫn được nhận ra", async () => {
  const { client, calls } = fake({ claims: null, error: new Error("fetch failed"), user: { id: "u2", email: "dm@x.y" } });
  assert.deepEqual(await currentIdentity(client), { id: "u2", email: "dm@x.y" });
  assert.deepEqual(calls, { getClaims: 1, getUser: 1 });
});

test("getClaims lỗi và getUser cũng không có người dùng (token sai/hết hạn): null", async () => {
  const { client } = fake({ claims: null, error: new Error("invalid jwt"), user: null });
  assert.equal(await currentIdentity(client), null);
});

test("claims thiếu sub nhưng có lỗi: coi như lỗi, hỏi getUser", async () => {
  const { client, calls } = fake({ claims: {}, error: new Error("x"), user: { id: "u3" } });
  assert.deepEqual(await currentIdentity(client), { id: "u3", email: null });
  assert.equal(calls.getUser, 1);
});
