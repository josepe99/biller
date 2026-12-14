#!/usr/bin/env node
/**
 * TypeScript baseline (cross-platform).
 *   node scripts/tsc-baseline.mjs update   -> stores the CURRENT errors in docs/offline/tsc-baseline.txt
 *   node scripts/tsc-baseline.mjs check    -> fails only when errors NOT in the baseline appear
 * The repo had type errors before the offline project (pdf, reports, auth...). New code must add none.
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

// "path(line,col): error TSxxxx: message" -> "path: error TSxxxx: message" (line numbers move around)
const current = [
  ...new Set(
    output
      .split(/\r?\n/)
      .filter((line) => /^[^\s].*\(\d+,\d+\): error TS\d+/.test(line))
      .map((line) => line.replace(/\(\d+,\d+\)/, '').replace(/\\/g, '/').trim()),
  ),
].sort()

if (mode === 'update') {
  writeFileSync(baselineFile, current.join('\n') + '\n')
  console.log(`baseline updated: ${current.length} known errors`)
  process.exit(0)
}

const baseline = new Set(
  existsSync(baselineFile) ? readFileSync(baselineFile, 'utf8').split(/\r?\n/).filter(Boolean) : [],
)
const fresh = current.filter((line) => !baseline.has(line))
if (fresh.length) {
  console.error('NEW TypeScript errors (not in docs/offline/tsc-baseline.txt):')
  for (const line of fresh) console.error('  ' + line)
  process.exit(1)
}
console.log(`typecheck ok: no new errors (${current.length} known, baseline ${baseline.size})`)
