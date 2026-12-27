import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { loadEnv, type Plugin } from "vite";
import { defineConfig } from "vitest/config";

/**
 * For static hosts (Netlify): writes a _redirects file that forwards /api/* to the
 * backend, so the browser keeps calling its own origin. Does nothing when no backend
 * address is configured, as in the Docker build where nginx does the proxying.
 */
function apiProxyRedirects(backendUrl: string | undefined): Plugin {
  const target = backendUrl?.replace(/\/+$/, "");
  return {
    name: "api-proxy-redirects",
    apply: "build",
    generateBundle() {
      if (!target) return;
      this.emitFile({
        type: "asset",
        fileName: "_redirects",
        source: `/api/*  ${target}/api/:splat  200!\n`,
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    plugins: [react(), tailwindcss(), apiProxyRedirects(env.VITE_BACKEND_URL)],
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    server: {
      port: Number(env.VITE_DEV_PORT) || 5173,
      proxy: {
        "/api": {
          target: env.VITE_API_PROXY_TARGET || "http://localhost:8000",
          changeOrigin: true,
          ws: true,
        },
      },
    },
    test: {
      environment: "node",
      include: ["src/**/*.test.ts"],
    },
  };
});
