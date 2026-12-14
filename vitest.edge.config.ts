import path from 'node:path'
import { defineConfig } from 'vitest/config'

/** Tests that need the real edge binary running (EDGE_URL). Started by `scripts/verify.mjs 3`, or by hand: see edge/README. */
export default defineConfig({
  resolve: { alias: { '@biller/pos-core': path.resolve(__dirname, 'pos-core/src'), '@sync-protocol': path.resolve(__dirname, 'sync-protocol') } },
  test: { include: ['tests/edge/**/*.test.ts'], environment: 'node', testTimeout: 30_000, hookTimeout: 60_000, pool: 'forks' },
})