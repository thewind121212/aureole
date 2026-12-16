import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const backend = process.env.AUREOLE_BACKEND ?? "http://127.0.0.1:8080";

// changeOrigin must stay false. The backend refuses a cookie-authenticated
// POST, PUT or DELETE whose Origin host differs from Host, so letting the
// proxy rewrite Host would make every change fail with 403.
const toBackend = { target: backend, changeOrigin: false };

const src = (path: string) => fileURLToPath(new URL(`./src/${path}`, import.meta.url));

export default defineConfig({
  // The backend serves the built app at / (crates/movie-api/src/web_app.rs).
  base: "/",
  plugins: [
    react(),
    {
      name: "precompress-web-assets",
      apply: "build",
      writeBundle({ dir }, bundle) {
        if (!dir) return;
        for (const name of Object.keys(bundle)) {
          if (!/^assets\/.*\.(js|css)$/.test(name)) continue;
          const path = join(dir, name);
          const bytes = readFileSync(path);
          writeFileSync(path + ".gz", gzipSync(bytes, { level: 9 }));
          writeFileSync(path + ".br", brotliCompressSync(bytes, {
            params: { [constants.BROTLI_PARAM_QUALITY]: 9 },
          }));
        }
      },
    },
  ],
  resolve: {
    alias: { "@": src("") },
  },
  css: {
    modules: { localsConvention: "camelCaseOnly" },
    preprocessorOptions: {
      scss: {
        // Every stylesheet gets the tokens, accessors and mixins without
        // importing them, so no component repeats a raw value.
        loadPaths: [src("styles")],
        additionalData: `@use "abstracts" as *;\n`,
      },
    },
  },
  build: {
    // hls.js (about 550 kB) sits in the player's own chunk, loaded only when something plays.
    chunkSizeWarningLimit: 700,
  },
  server: {
    proxy: {
      "/api": { ...toBackend, ws: true },
      "/hls": toBackend,
      "/health": toBackend,
    },
  },
});
