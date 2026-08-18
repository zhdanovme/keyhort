import { fileURLToPath, URL } from "node:url";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

export default defineConfig({
  root: "../..",
  cacheDir: "node_modules/.vite/admin-web",
  plugins: [vue()],
  resolve: {
    alias: {
      "@vue/test-utils": fileURLToPath(
        new URL("../../node_modules/@vue/test-utils", import.meta.url),
      ),
      vue: fileURLToPath(new URL("../../node_modules/vue", import.meta.url)),
    },
  },
  server: {
    fs: {
      allow: ["../.."],
    },
  },
  test: {
    environment: "jsdom",
    include: ["tests/ui/admin-web/**/*.test.ts"],
  },
});
