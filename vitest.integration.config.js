import { defineConfig } from 'vitest/config';

// Integration tests: the app's OBD-II protocol layer against the simulated
// ELM327 over a pseudo-terminal pair (needs socat). Run: npm run test:integration
export default defineConfig({
  test: {
    include: ['test/integration/**/*.test.js'],
    environment: 'node',
    testTimeout: 15000,
    hookTimeout: 15000,
    fileParallelism: false,
  },
});
