import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Linked workspace CommonJS needs conversion for the browser dev server.
  optimizeDeps: { include: ["shared"] },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api": { target: "http://127.0.0.1:3000", changeOrigin: true } },
  },
  preview: { port: 4173, strictPort: true },
});
