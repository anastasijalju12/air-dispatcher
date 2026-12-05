import { defineConfig, type Plugin } from 'vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

const root = resolve(here, 'web');

/** In dev, serve /play, /screen and /admin without the trailing slash, like the production server. */
function cleanUrls(): Plugin {
  return {
    name: 'air-clean-urls',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url && /^\/(play|screen|admin)(\?|$)/.test(req.url)) req.url = req.url.replace(/^\/(\w+)/, '/$1/');
        next();
      });
    },
  };
}

export default defineConfig({
  root,
  plugins: [cleanUrls()],
  build: {
    outDir: resolve(here, 'dist/web'),
    emptyOutDir: true,
    target: 'es2020',
    rollupOptions: {
      input: {
        index: resolve(root, 'index.html'),
        play: resolve(root, 'play/index.html'),
        screen: resolve(root, 'screen/index.html'),
        admin: resolve(root, 'admin/index.html'),
      },
    },
  },
  server: {
    host: true,
    port: 5173,
    proxy: { '/api': 'http://localhost:8080' },
  },
});
