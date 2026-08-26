import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Frontend build/dev configuration.
 *
 * The dev server proxies `/api` to the Braniac backend so the browser always
 * talks to one origin. That keeps CORS out of the runtime entirely and makes
 * the dev and production data paths identical.
 */
const backendPort = Number(process.env.BRANIAC_PORT ?? 7410);
const backendHost = process.env.BRANIAC_HOST ?? '127.0.0.1';

export default defineConfig({
  root: 'src/client',
  base: './',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 7411,
    strictPort: true,
    proxy: {
      '/api': {
        target: `http://${backendHost}:${backendPort}`,
        changeOrigin: false,
        // SSE must stream rather than buffer.
        ws: false,
      },
    },
  },
  build: {
    outDir: '../../dist/client',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
    reportCompressedSize: false,
  },
});
