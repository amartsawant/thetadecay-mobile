import { defineConfig } from 'vitest/config';

// One test run for the whole repo: every *.test.ts under apps/, packages/, tools/ and tests/.
export default defineConfig({
  test: {
    include: [
      'apps/*/src/**/*.test.ts',
      'packages/*/src/**/*.test.ts',
      'tools/**/*.test.ts',
      'tests/**/*.test.ts',
    ],
    environment: 'node',
  },
});
