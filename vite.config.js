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
});
