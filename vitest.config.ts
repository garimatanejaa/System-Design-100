import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["web/lib/**/*.test.ts", "web/components/**/*.test.tsx"],
    testTimeout: 60000,
    hookTimeout: 120000,
  },
});
