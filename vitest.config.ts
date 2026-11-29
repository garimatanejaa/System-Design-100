import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["scripts/**/*.test.ts", "web/lib/**/*.test.ts", "web/components/**/*.test.tsx"],
    testTimeout: 60000,
    // build-content's beforeAll compiles and runs every question's Demo; slow CI runners need more than the 10s default
    hookTimeout: 120000,
  },
});
