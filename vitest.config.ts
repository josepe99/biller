import path from 'node:path'
import { defineConfig } from 'vitest/config'

/**
 * Test runner for the whole TypeScript side (unit, hooks/components, cloud integration).
 * - `tests/unit/**`         pure functions, no database
 * - `tests/integration/**`  need MongoDB (replica set); each file gets its own throw-away database
 * Run: `npm test` (everything) Â· `npm run test:unit` Â· `npm run test:int`
 */
export default defineConfig({
  // tsconfig has `jsx: preserve` (Next compiles it); tests need the automatic React runtime
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@biller/pos-core': path.resolve(__dirname, 'pos-core/src'),
      '@sync-protocol': path.resolve(__dirname, 'sync-protocol'),
    },
  },
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    // needs the real edge binary: run by `npm run test:edge` (vitest.edge.config.ts)
    exclude: ['tests/edge/**', 'node_modules/**'],
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 90_000,
    // Integration files create and drop their own database, so files may run in parallel.
    pool: 'forks',
    coverage: {
      provider: 'v8',
      include: ['src/lib/**', 'pos-core/src/**'],
      reporter: ['text-summary', 'lcov'],
    },
  },
})
