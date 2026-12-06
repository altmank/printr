import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^@p1l\/core$/, replacement: r('../core/src/index.ts') },
      { find: /^@p1l\/core\/(.*)$/, replacement: r('../core/src/$1') },
      { find: /^@\/(.*)$/, replacement: r('./src/$1') },
    ],
  },
  server: {
    port: 5173,
    strictPort: true,
    // core source and the library live outside this package
    fs: { allow: [r('..'), r('../../library')] },
  },
  preview: { port: 4173, strictPort: true },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
