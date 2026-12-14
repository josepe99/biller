import path from 'node:path'
import { defineConfig } from 'vitest/config'

/**
 * End-to-end scenarios against the REAL stack (docker-compose.e2e.yml): the Rust edge binary and the Next cloud.
 * The test process talks to the cloud database directly (Prisma) to arrange and verify, and to the edge over HTTP like
 * a cashier's browser would. Start the stack first: `bash scripts/e2e-stack.sh up`; run: `npm run test:e2e`.
 */
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@biller/pos-core': path.resolve(__dirname, 'pos-core/src'),
      '@sync-protocol': path.resolve(__dirname, 'sync-protocol'),
    },
  },
  test: {
    include: ['tests/e2e/**/*.e2e.test.ts'],
    environment: 'node',
    // the cloud's database in the e2e stack (never `pos-system`)
    env: { DATABASE_URL: 'mongodb://127.0.0.1:27117/biller_e2e?replicaSet=rs0&directConnection=true&maxPoolSize=4' },
    testTimeout: 120_000,
    hookTimeout: 300_000,
    // one world, scenarios run in order
    fileParallelism: false,
    pool: 'forks',
  },
})