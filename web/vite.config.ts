import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev server proxies API + auth to the Fastify backend on :8080.
// Production build emits static assets into ./dist, served by the backend.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8080',
      '/auth': 'http://localhost:8080',
    },
  },
});
