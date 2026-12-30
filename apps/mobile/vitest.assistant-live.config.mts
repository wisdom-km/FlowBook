import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["tests/assistantProvider.live.ts"], environment: "node", testTimeout: 1_500_000,
    silent: true, allowOnly: false, maxWorkers: 1 },
});
