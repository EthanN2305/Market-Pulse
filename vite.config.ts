import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Vite is consumed in middleware mode by server.ts during dev, and used as a
// standard bundler (`vite build`) to emit the client SPA into dist/client.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
  },
  server: {
    middlewareMode: false,
  },
});
