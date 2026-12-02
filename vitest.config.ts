import { defineConfig } from "vitest/config";

// The office engine in shared/ is pure TypeScript, so a plain Node environment is enough.
export default defineConfig({
  test: { include: ["shared/**/*.test.ts", "worker/**/*.test.ts"], environment: "node" },
});
