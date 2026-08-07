import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Notes for the dev container:
 *  - `host: true` is required, otherwise Vite binds to 127.0.0.1 inside the
 *    container and VS Code cannot forward port 5173.
 *  - `/db` is proxied to CouchDB so the browser never makes a cross-origin
 *    request in development — you do not need to configure CORS to work locally.
 *    Set COUCH_TARGET in .env to point at your unRAID box.
 *  - If COUCH_USER / COUCH_PASSWORD (no VITE_ prefix) are set, the proxy adds
 *    the Basic auth header server-side, so credentials never reach the browser.
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = env.COUCH_TARGET || 'http://127.0.0.1:5984';
  const proxyUser = env.COUCH_USER || '';
  const proxyPassword = env.COUCH_PASSWORD || '';

  return {
    plugins: [react()],

    server: {
      host: true,
      port: 5173,
      strictPort: true,
      proxy: {
        '/db': {
          target,
          changeOrigin: true,
          secure: false,
          rewrite: (path) => path.replace(/^\/db/, ''),
          configure: (proxy) => {
            if (!proxyUser) return;
            const auth = Buffer.from(`${proxyUser}:${proxyPassword}`).toString('base64');
            proxy.on('proxyReq', (proxyReq) => {
              if (!proxyReq.getHeader('authorization')) {
                proxyReq.setHeader('authorization', `Basic ${auth}`);
              }
            });
          },
        },
      },
    },

    preview: {
      host: true,
      port: 4173,
      strictPort: true,
    },

    build: {
      outDir: 'dist',
      emptyOutDir: true,
      sourcemap: true,
    },
  };
});
