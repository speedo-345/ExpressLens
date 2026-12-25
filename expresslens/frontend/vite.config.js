import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const backendTarget = process.env.EXPRESSLENS_DEV_TARGET || "http://127.0.0.1:3000";
// Keep changeOrigin false so Host, Origin, and Sec-Fetch-Site reach ExpressLens intact.
const proxyRule = { target: backendTarget, changeOrigin: false };

export default defineConfig({
  plugins: [react()],
  base: '/docs/',
  build: { outDir: "dist" },
  server: {
    host: "127.0.0.1",
    proxy: {
      "^/__expresslens_": proxyRule,
      "/api": proxyRule,
    },
  },
});

