#!/usr/bin/env node
/**
 * TypeScript baseline (cross-platform).
 *   node scripts/tsc-baseline.mjs update   -> stores the CURRENT errors in docs/offline/tsc-baseline.txt
 *   node scripts/tsc-baseline.mjs check    -> fails only when errors NOT in the baseline appear
 * The repo had type errors before the offline project (pdf, reports, auth...). New code must add none.
 *
 * An error is identified by `file: TSxxxx` (message text and line numbers are NOT compared: TypeScript
 * prints object types with fields in a different order from run to run). The same file may have the
 * same code several times; more occurrences than in the baseline count as new errors.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const baselineFile = path.join(root, 'docs/offline/tsc-baseline.txt')
const mode = process.argv[2] ?? 'check'

// Run tsc with the current Node (no shell: works the same on Windows, WSL and Docker)
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc')
const run = spawnSync(process.execPath, [tsc, '--noEmit', '-p', '.'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`

const keys = output
  .split(/\r?\n/)
  .map((line) => /^(\S.*?)\(\d+,\d+\): error (TS\d+):/.exec(line))
  .filter(Boolean)
  .map((m) => `${m[1].replace(/\\/g, '/')}: ${m[2]}`)
  // .next/ holds generated Next.js type files that depend on old builds on this machine
  .filter((key) => !key.startsWith('.next/'))
  .sort()

const count = (list) => list.reduce((map, k) => map.set(k, (map.get(k) ?? 0) + 1), new Map())

if (mode === 'update') {
  writeFileSync(baselineFile, keys.join('\n') + '\n')
  console.log(`baseline updated: ${keys.length} known errors`)
  process.exit(0)
}

const baseline = existsSync(baselineFile) ? readFileSync(baselineFile, 'utf8').split(/\r?\n/).filter(Boolean) : []
const known = count(baseline)
const fresh = [...count(keys)].filter(([k, n]) => n > (known.get(k) ?? 0))
if (fresh.length) {
  console.error('NEW TypeScript errors (not in docs/offline/tsc-baseline.txt):')
  for (const [k, n] of fresh) console.error(`  ${k}  (${n} now, ${known.get(k) ?? 0} in the baseline)`)
  process.exit(1)
}
console.log(`typecheck ok: no new errors (${keys.length} known, baseline ${baseline.length})`)
