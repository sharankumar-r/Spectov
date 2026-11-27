import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react()],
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
