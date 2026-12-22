import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

// Gecko blocks stylesheets requested with CORS from chrome://
const dropCrossorigin = {
  name: "drop-crossorigin",
  apply: "build",
  transformIndexHtml: {
    order: "post",
    handler: (html) => html.replaceAll(" crossorigin", ""),
  },
};

export default defineConfig({
  // Relative, so the bundle also loads from chrome:// inside Firefox
  base: "./",
  plugins: [react(), dropCrossorigin],
  build: {
    rollupOptions: {
      // index.html is the browser shell preview, newtab.html ships in Firefox
      input: ["index.html", "newtab.html"].map((file) => path.resolve(__dirname, file)),
      // Stable filenames prevent Gecko startupCache from referencing stale hashed
      // bundles inside omni.ja after a rebuild (causes a blank/black about:newtab).
      output: {
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: "assets/[name][extname]",
      },
    },
  },
  server: {
    port: 5173,
    fs: {
      // Allow importing shared UIKit tokens from ../chrome/tokens
      allow: [path.resolve(__dirname, "..")],
    },
  },
  resolve: {
    alias: {
      "@chrome": path.resolve(__dirname, "../chrome"),
    },
  },
});
