import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  root: fileURLToPath(new URL("..", import.meta.url)),
  test: {
    include: ["tests/contract/**/*.test.ts", "tests/integration/**/*.test.ts"],
    exclude: ["tests/ui/**"],
    fileParallelism: false,
    hookTimeout: 15_000,
    testTimeout: 30_000,
  },
});
