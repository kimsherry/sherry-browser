import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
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
