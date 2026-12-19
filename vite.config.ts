import { defineConfig } from 'vite';

export default defineConfig({
  define: {
    __BUILD_ID__: JSON.stringify(
      new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC'),
  },
  build: { outDir: 'dist/client', emptyOutDir: false },
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:8787', '/health': 'http://localhost:8787' },
  },
});
