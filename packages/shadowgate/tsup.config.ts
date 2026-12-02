import { defineConfig } from 'tsup';

export default defineConfig([
  {
    entry: { index: 'src/index.ts' },
    format: ['esm'],
    dts: true,
    clean: true,
    sourcemap: true,
    treeshake: true,
  },
  {
    entry: { shadowgate: 'src/index.ts' },
    format: ['iife'],
    // Module namespace goes on ShadowGateSDK so window.ShadowGate stays the instance (README's 3-line integration).
    globalName: 'ShadowGateSDK',
    noExternal: ['zod'],
    outExtension() {
      return { js: '.iife.js' };
    },
    sourcemap: true,
    minify: true,
  },
]);
