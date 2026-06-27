import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  base: '/docs/',
  build: { outDir: "dist" },
  server: {
    proxy: {
      "/__expresslens_routes": "http://localhost:3000",
      "/__expresslens_analyze": "http://localhost:3000",
      "/__expresslens_ping": "http://localhost:3000",
      "/__expresslens_analytics": "http://localhost:3000",
      "/__expresslens_export_yaml": "http://localhost:3000",
      "/__expresslens_cache_stats": "http://localhost:3000",
    },
  },
});

