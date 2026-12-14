#!/usr/bin/env node
/**
 * Phase gates of the offline/edge project (docs/offline/06-phases.md).
 *
 *   node scripts/verify.mjs <0..7|all> [--skip-docker]
 *
 * Gates are cumulative: `verify 3` runs the gates of phases 0, 1, 2 and 3 and stops at the first failure.
 * It is the ONLY criterion for "phase finished". Add the steps of a phase when that phase is implemented.
 *
 * Environment (see docs/offline/DECISIONS.md):
 *  - Node tests run on the host against MongoDB at localhost:27017 (compose started with MONGO_PORT=27017).
 *  - Docker / Rust run inside WSL on Windows (`wsl -d Ubuntu -- bash -lc ...`), directly elsewhere.
 */
import { spawnSync } from 'node:child_process'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const isWin = process.platform === 'win32'
const args = process.argv.slice(2)
const target = args.find((a) => !a.startsWith('--')) ?? 'all'
const skipDocker = args.includes('--skip-docker')

const log = (msg) => console.log(msg)
const wslPath = root.replace(/^([A-Za-z]):/, (_, d) => `/mnt/${d.toLowerCase()}`).replace(/\\/g, '/')

/** Runs a command, streaming its output. Returns true on exit code 0. */
function run(cmd, cmdArgs, opts = {}) {
  const res = spawnSync(cmd, cmdArgs, { cwd: root, stdio: 'inherit', shell: false, ...opts })
  return res.status === 0
}
const node = (...a) => run(process.execPath, a)
const npm = (...a) => (isWin ? run('cmd.exe', ['/c', 'npm', ...a]) : run('npm', a))
/** Runs a shell snippet where Docker lives (WSL on Windows). */
const inDockerHost = (script) =>
  isWin ? run('wsl', ['-d', 'Ubuntu', '--', 'bash', '-lc', `cd "${wslPath}" && ${script}`]) : run('bash', ['-lc', script])

function canConnect(host, port, ms = 3000) {
  return new Promise((resolve) => {
    const s = net.connect({ host, port })
    const done = (ok) => (s.destroy(), resolve(ok))
    s.setTimeout(ms, () => done(false))
    s.once('connect', () => done(true))
    s.once('error', () => done(false))
  })
}

const mongoUp = {
  name: 'MongoDB reachable at localhost:27017',
  run: async () => {
    if (await canConnect('127.0.0.1', 27017)) return true
    log('  MongoDB is not reachable. Start it:  MONGO_PORT=27017 docker compose -f docker-compose.dev.yml up -d mongo')
    log('  (on Windows keep a WSL session open: wsl -d Ubuntu -- sleep infinity)')
    return false
  },
}

/** Steps added by each phase. */
const phases = {
  0: [
    { name: 'unit tests', run: () => npm('run', 'test:unit') },
    mongoUp,
    { name: 'integration tests', run: () => npm('run', 'test:int') },
    { name: 'typecheck (no new errors vs baseline)', run: () => node('scripts/tsc-baseline.mjs', 'check') },
    {
      name: 'docker build (Dockerfile.dev)',
      skip: skipDocker,
      run: () => inDockerHost('docker build -f Dockerfile.dev -t biller-dev-verify .'),
    },
  ],
}

const appUp = {
  name: 'cloud app reachable at localhost:3000',
  run: async () => {
    if (await canConnect('127.0.0.1', 3000)) return true
    log('  The app is not running. Start it:  MONGO_PORT=27017 APP_PORT=3000 docker compose -f docker-compose.dev.yml up -d')
    log('  (inside the container DATABASE_URL must point to mongo:27017, see docs/offline/DECISIONS.md)')
    return false
  },
}

// Phase 1: pos-core + PosApi port. The unit and integration suites of phase 0 already include the
// golden vectors, the hook tests and the PosApi conformance suite (tests/conformance).
phases[1] = [
  { name: 'next build', run: () => npm('run', 'build') },
  appUp,
  { name: 'smoke: main pages render (200, no error page)', run: () => node('scripts/smoke-pages.mjs') },
]

// Phase 2: cloud sync surface. Sync/tombstone/ownership/admin tests run inside test:int (phase 0 step);
// here: the shared protocol contract, the build with the new routes, and the pages/API on a live app.
phases[2] = [
  { name: 'contract tests (sync-protocol schema + fixtures)', run: () => run(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', 'tests/contract']) },
  { name: 'next build', run: () => npm('run', 'build') },
  appUp,
  { name: 'smoke: pages render, sync API answers 401 without a key', run: () => node('scripts/smoke-pages.mjs') },
]
// Phase 3: the Rust edge core. fmt + clippy + tests (golden vectors, crash/atomicity, openapi drift, HTTP API),
// then the SAME PosApi conformance suite that runs against the cloud, now against the real edge binary.
const cargo = (...a) => inDockerHost(`bash edge/scripts/cargo.sh ${a.join(' ')}`)
phases[3] = [
  { name: 'cargo fmt --check', run: () => cargo('fmt', '--all', '--', '--check') },
  { name: 'cargo clippy -D warnings', run: () => cargo('clippy', '--workspace', '--all-targets', '--features', 'test-support', '--', '-D', 'warnings') },
  { name: 'cargo test (core, store, api, binary)', run: () => cargo('test', '--workspace', '--features', 'test-support') },
  {
    name: 'PosApi conformance against the real edge binary (24 cases)',
    run: async () => {
      if (!inDockerHost('bash scripts/edge-test-server.sh start')) return false
      const env = { ...process.env, EDGE_URL: 'http://localhost:18080' }
      const ok = run(isWin ? 'cmd.exe' : 'npm', isWin ? ['/c', 'npm', 'run', 'test:edge'] : ['run', 'test:edge'], { env })
      inDockerHost('bash scripts/edge-test-server.sh stop')
      return ok
    },
  },
]
// Phase 4: sync engine. Its Rust tests (wiremock, contract fixtures, property model) already ran in phase 3's `cargo test`
// (the workspace includes edge-sync). Here: the REAL edge against the REAL cloud (S1, S2, S4, S10, S11).
phases[4] = [
  {
    name: 'e2e: real edge <-> real cloud (S1, S2, S4, S10, S11)',
    run: () => {
      if (!inDockerHost('bash scripts/e2e-stack.sh up')) return false
      const ok = npm('run', 'test:e2e')
      inDockerHost('bash scripts/e2e-stack.sh down')
      return ok
    },
  },
]
const last = Math.max(...Object.keys(phases).map(Number))
const upTo = target === 'all' ? last : Number(target)
if (!Number.isInteger(upTo) || upTo < 0 || upTo > 7) {
  console.error('usage: node scripts/verify.mjs <0..7|all> [--skip-docker]')
  process.exit(2)
}
if (upTo > last) {
  console.error(`Phase ${upTo} has no gate defined yet (implemented gates: 0..${last}).`)
  process.exit(2)
}

let failed = null
outer: for (let p = 0; p <= upTo; p++) {
  for (const step of phases[p] ?? []) {
    if (step.skip) {
      log(`\n- [phase ${p}] ${step.name}: SKIPPED`)
      continue
    }
    log(`\n=== [phase ${p}] ${step.name}`)
    const ok = await step.run()
    if (!ok) {
      failed = `[phase ${p}] ${step.name}`
      break outer
    }
  }
}

if (failed) {
  console.error(`\nGATE FAILED -> ${failed}`)
  process.exit(1)
}
log(`\nGATE OK: phases 0..${upTo}`)
