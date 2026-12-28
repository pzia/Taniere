import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    maxWorkers: 4,
    testTimeout: 15_000,
    hookTimeout: 30_000,
    coverage: {
      reporter: ["text", "html"],
    },
  },
});
