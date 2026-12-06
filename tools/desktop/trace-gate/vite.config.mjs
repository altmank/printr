// Bundles entry.ts (real core Printer + TauriBleTransport) into one IIFE that run.mjs injects into the app over CDP.
import { fileURLToPath } from 'node:url';
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
export default {
  logLevel: 'warn',
  build: {
    outDir: here('./out'), emptyOutDir: true, minify: false,
    lib: { entry: here('./entry.ts'), name: 'p1lTauri', formats: ['iife'], fileName: () => 'harness.js' },
  },
  resolve: { alias: { '@p1l/core': here('../../../app/core/src/index.ts') } },
};
