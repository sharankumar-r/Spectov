import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

function carenowMockBackendPlugin(): Plugin {
  return {
    name: 'carenow-mock-backend',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === '/api/book' && req.method === 'POST') {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ status: 'confirmed', bookingId: `CN-${Date.now()}` }));
          return;
        }
        if (req.url === '/bench/results/results.json') {
          const benchPath = resolve(__dirname, '../../bench/results/results.json');
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          if (existsSync(benchPath)) {
            res.end(readFileSync(benchPath, 'utf-8'));
          } else {
            res.end(JSON.stringify({ available: false }));
          }
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), carenowMockBackendPlugin()],
  resolve: {
    alias: {
      '@shadowgate/sdk': resolve(__dirname, '../../packages/shadowgate/src/index.ts'),
    },
  },
  server: {
    port: 3000,
    host: '127.0.0.1',
  },
});
