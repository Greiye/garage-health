import { defineConfig } from 'vite';
import { resolve } from 'node:path';
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1500,
    // share.html: read-only viewer for mechanic share links (no app code in it).
    rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), share: resolve(import.meta.dirname, 'share.html') } },
  },
  test: {
    include: ['test/*.test.js'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'lcov'],
      // Pure logic modules (no DOM, IndexedDB or native bridge). UI and scene code is checked by the build + smoke tests.
      include: ['src/obd/{dtc,pids,filter,csvImport,promptTransport}.js', 'src/data/{health,inspection}.js', 'src/share/crypto.js'],
      thresholds: { lines: 85, branches: 65, functions: 60 },
    },
  },
});
