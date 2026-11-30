import { defineConfig } from 'vitest/config';

// The same tests run in both environments: client and server must agree on every rule.
export default defineConfig({
  test: {
    projects: [
      { test: { name: 'node', environment: 'node', include: ['src/**/*.test.ts'] } },
      { test: { name: 'browser-like', environment: 'jsdom', include: ['src/**/*.test.ts'] } },
    ],
  },
});
