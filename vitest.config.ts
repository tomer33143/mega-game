import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    environment: 'node',
    // Child processes, not worker threads: Node 16 on Windows sometimes dies with
    // "Check failed: result.second" (a V8 ArrayBuffer bug) when threads share buffers.
    threads: false,
    include: ['lib/**/*.test.ts', 'tests/**/*.test.ts'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});
