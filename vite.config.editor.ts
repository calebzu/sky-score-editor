import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

/**
 * Vite config for the score editor (separate from Remotion).
 *
 * Entry: `editor.html` (project root); main component `src/editor/index.tsx`.
 * Dev server on :5175; backend editor-server.mjs on :5174.
 * Fully decoupled from Remotion — `npm run studio` does not read this config.
 */
export default defineConfig({
  plugins: [react()],
  root: __dirname,
  // Relative asset paths so the production build loads correctly under file://
  // (the packaged Electron app loads dist-editor/editor.html from disk).
  base: "./",
  server: {
    port: 5175,
    strictPort: true,
    open: "/editor.html",
  },
  build: {
    rollupOptions: {
      input: resolve(__dirname, "editor.html"),
    },
    outDir: "dist-editor",
  },
});
