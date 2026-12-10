// Cho phép `node --test` chạy thẳng mã TypeScript của app: import không đuôi, alias "@/", JSON.
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    let target = null;
    if (specifier.startsWith("@/")) target = path.join(root, specifier.slice(2));
    else if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      target = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
    }
    if (target) {
      for (const candidate of [target, `${target}.ts`, `${target}.tsx`, path.join(target, "index.ts")]) {
        if (existsSync(candidate) && !candidate.endsWith(path.sep)) {
          try { if (!require_isFile(candidate)) continue; } catch { continue; }
          const url = pathToFileURL(candidate).href;
          if (candidate.endsWith(".json")) return { url, format: "json", importAttributes: { type: "json" }, shortCircuit: true };
          return { url, shortCircuit: true };
        }
      }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith(".json")) return next(url, { ...context, importAttributes: { type: "json" } });
    return next(url, context);
  },
});

import { statSync } from "node:fs";
function require_isFile(p) { return statSync(p).isFile(); }
