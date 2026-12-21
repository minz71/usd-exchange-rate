import { defineConfig } from "vitest/config";
import type { Plugin } from "vite";
import solid from "vite-plugin-solid";

/** api/ 底下的函式名稱只允許小寫英數與連字號，避免拼出任意路徑 */
const API_NAME = /^[a-z0-9-]+$/;

/**
 * 本機開發用：把 /api/<name> 轉給 api/<name>.ts 的 GET 處理器，
 * 讓 `pnpm dev` 不必 `vercel dev`（不用連結 Vercel 專案）也能跑完整前後端。
 * 只在 dev server 生效，正式環境由 Vercel 直接執行 api/ 底下的函式。
 */
function devApi(): Plugin {
  return {
    name: "usd-exchange:dev-api",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/api/")) return next();
        const name = req.url.slice("/api/".length).split(/[?/]/)[0] ?? "";
        if (!API_NAME.test(name) || (req.method !== "GET" && req.method !== "HEAD")) {
          res.statusCode = 404;
          res.end();
          return;
        }
        try {
          const mod = await server.ssrLoadModule(`/api/${name}.ts`);
          const handler: unknown = mod.GET;
          if (typeof handler !== "function") {
            res.statusCode = 404;
            res.end();
            return;
          }
          const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);
          const response = (await handler(new Request(url, { method: req.method }))) as Response;
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (error) {
          next(error);
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [solid(), devApi()],
  build: {
    target: "es2022",
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "server/**/*.test.ts"],
  },
});
