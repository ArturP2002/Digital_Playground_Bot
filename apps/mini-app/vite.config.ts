import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function tonconnectManifest(
  req: { headers: { host?: string } },
  res: { setHeader: (name: string, value: string) => void; end: (body: string) => void },
) {
  const host = req.headers.host || 'localhost:5173';
  const proto = host.includes('localhost') || host.startsWith('127.') ? 'http' : 'https';
  const origin = `${proto}://${host}`;
  res.setHeader('Content-Type', 'application/json');
  res.end(
    JSON.stringify({
      url: origin,
      name: 'Digital Playground',
      iconUrl: `${origin}/assets/home/hero-gift.webp`,
    }),
  );
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'tonconnect-manifest',
      configureServer(server) {
        server.middlewares.use('/tonconnect-manifest.json', tonconnectManifest);
      },
      configurePreviewServer(server) {
        server.middlewares.use('/tonconnect-manifest.json', tonconnectManifest);
      },
    },
  ],
  define: {
    global: 'globalThis',
  },
  resolve: {
    alias: {
      buffer: 'buffer',
    },
  },
  optimizeDeps: {
    include: ['buffer'],
  },
  server: {
    port: 5173,
    strictPort: false,
    // Разрешаем внешние хосты (ngrok/cloudflared) для локального теста Telegram Mini App
    allowedHosts: true,
    fs: {
      allow: [path.resolve(import.meta.dirname, '..')],
    },
    proxy: {
      '/v1': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
