import { defineConfig } from 'vitest/config';
import path from 'path';

/** Browser checks (stage 5.5): `npm run test:screens`, with the dev server running. */
export default defineConfig({
  test: {
    environment: 'node',
    threads: false,
    include: ['tests/e2e/**/*.e2e.ts'],
    testTimeout: 60_000,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});
