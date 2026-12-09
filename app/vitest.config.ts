import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30000,
    pool: 'forks',
    // the tests write their source files a moment before sending them: no wait for a build to finish
    env: { SAMSYNC_SOURCE_SETTLE: '0' },
  },
});
