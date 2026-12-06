import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // GitHub Pages project site. Override with VITE_BASE for another host.
  base: process.env.VITE_BASE ?? "/mandate-fleet/",
  server: {
    fs: {
      allow: [".."],
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});
