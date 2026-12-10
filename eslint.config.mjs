import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "public/**", "next-env.d.ts"]),
  {
    // Giao diện game chuyển nguyên từ 3 app cũ: giữ nguyên mã, nới các luật kiểu dữ liệu.
    files: ["app/_games/**", "lib/scenarios/**", "tests/**"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@next/next/no-img-element": "off",
      "react-hooks/exhaustive-deps": "off",
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/purity": "off",
      "react-hooks/refs": "off",
      "react-hooks/immutability": "off",
      "react-hooks/static-components": "off",
      "@typescript-eslint/no-unused-vars": "off",
      "@typescript-eslint/ban-ts-comment": "off",
      "@next/next/no-html-link-for-pages": "off",
    },
  },
  {
    // State phòng là JSON tự do do từng kịch bản định nghĩa.
    files: ["lib/server/**", "lib/client/**"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
  {
    // Các effect đọc localStorage / tải dữ liệu sau khi hydrate là chủ ý.
    rules: { "react-hooks/set-state-in-effect": "off", "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }] },
  },
]);
