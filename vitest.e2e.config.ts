import { defineConfig } from 'vitest/config';

// Each file has a Chrome of its own and they run side by side. Two at most, to be kind to memory.
export default defineConfig({
  test: { include: ['tests/e2e/**/*.test.ts'], testTimeout: 30_000, maxWorkers: 2 },
});
