#!/usr/bin/env node
/* How often does it fail? Runs a command many times and says what the count can and cannot tell.
 *   node flake.mjs --cmd "npx vitest run cart.test.ts" --runs 40 [--busy 8]     --busy keeps so many processors occupied
 *   node flake.mjs --compare 5/40,0/40                                          failures/runs before and after a fix */
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { fail, parseArgs, whole } from './shared.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['json'], values: ['cmd', 'runs', 'busy', 'compare', 'root'] })
const percent = (share) => `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`

/** The range the true rate is in, 19 times of 20 (Wilson). */
function range(failed, runs) {
  const z = 1.96, p = failed / runs, d = 1 + z ** 2 / runs
  const mid = (p + z ** 2 / (2 * runs)) / d, half = (z / d) * Math.sqrt((p * (1 - p)) / runs + z ** 2 / (4 * runs ** 2))
  return [Math.max(0, mid - half), Math.min(1, mid + half)]
}
const logFact = (n) => { let sum = 0; for (let i = 2; i <= n; i += 1) sum += Math.log(i); return sum }
/** Fisher's exact test, one-sided: the chance of an improvement this large if nothing had changed. */
function byLuck(a, n, b, m) {
  const total = a + b
  const chance = (x) => Math.exp(logFact(n) - logFact(x) - logFact(n - x) + logFact(m) - logFact(total - x) - logFact(m - total + x) - logFact(n + m) + logFact(total) + logFact(n + m - total))
  let sum = 0
  for (let x = a; x <= Math.min(n, total); x += 1) if (total - x <= m) sum += chance(x)
  return Math.min(1, sum)
}

if (args.compare !== undefined) {
  const [[a, n] = [], [b, m] = []] = args.compare.split(',').map((pair) => pair.split('/').map(Number))
  if (![a, n, b, m].every(Number.isInteger) || a > n || b > m) fail('--compare wants failures/runs,failures/runs')
  const luck = byLuck(a, n, b, m)
  console.log(`before ${a} of ${n} (${percent(a / n)}), after ${b} of ${m} (${percent(b / m)}). The chance of this without a fix: ${percent(luck)}.`)
  if (luck > 0.05) {
    /** The same test, asked how many clean runs would satisfy it. With few failures before, no number does: then the first count is too small. */
    const enough = (limit) => { let low = m, high = limit; if (byLuck(a, n, 0, high) > 0.05) return null; while (low < high) { const middle = Math.floor((low + high) / 2); if (byLuck(a, n, 0, middle) <= 0.05) high = middle; else low = middle + 1 } return low }
    const needed = a > 0 && b === 0 ? enough(5_000) : null
    console.log(b > 0 || a === 0 ? 'Not proof of a fix.' : needed === null ? `Not proof yet, and more runs after the fix cannot make it so: ${a} failure${a === 1 ? '' : 's'} in ${n} is too little to compare with. Put the old code back and run it more often, or make the failure happen at will.` : `Not proof yet. ${needed} clean runs after the fix would be.${needed > 200 ? ' More failures counted on the old code, or one made to happen at will, is a shorter way.' : ''}`)
  } else console.log('Too unlikely to be luck.')
  process.exit(0)
}
if (args.cmd === undefined) fail('--cmd "<command>" or --compare a/n,b/m is needed', { help: true })
const runs = whole(args, 'runs', 20)
const busy = Array.from({ length: whole(args, 'busy', 0, { least: 0 }) }, () => spawn(process.execPath, ['-e', 'for(;;);'], { stdio: 'ignore' }))
const quiet = () => busy.forEach((worker) => worker.kill('SIGKILL'))
process.on('exit', quiet)
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130))

const once = () => new Promise((done) => {
  let out = ''
  const began = Date.now()
  const child = spawn(args.cmd, { cwd: resolve(args.root ?? '.'), shell: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CI: '1', NO_COLOR: '1', FORCE_COLOR: '0' } })
  child.stdout.on('data', (chunk) => (out += chunk))
  child.stderr.on('data', (chunk) => (out += chunk))
  child.on('close', (code) => done({ ok: code === 0, ms: Date.now() - began, out }))
})
/** The line that says what went wrong, without the numbers that differ from run to run. */
const why = (out) => (out.split('\n').map((line) => line.trim()).find((line) => /(?:Error|Expected|expected|✕|✗|FAIL|Timed out|timed out)/u.test(line)) ?? out.trim().split('\n').at(-1) ?? 'no output').replaceAll(/\d+(?:\.\d+)?\s?ms/gu, 'N ms').slice(0, 200)

const seen = new Map(), times = []
let failed = 0
for (let index = 0; index < runs; index += 1) {
  const { ok, ms, out } = await once()
  times.push(ms)
  if (!ok) (failed += 1, seen.set(why(out), (seen.get(why(out)) ?? 0) + 1))
  if (!args.json) process.stderr.write(ok ? '.' : 'F')
}
quiet()
const [low, high] = range(failed, runs)
times.sort((a, b) => a - b)
const median = times[Math.floor(times.length / 2)]
if (args.json) console.log(JSON.stringify({ runs, failed, low, high, medianMs: median, why: Object.fromEntries(seen) }, null, 1))
else {
  console.log(`\n\nFailed ${failed} of ${runs}. The true rate is most likely between ${percent(low)} and ${percent(high)}. A run takes ${(median / 1_000).toFixed(1)} s.`)
  if (failed === 0) console.log(`That is no proof it never fails: it may still fail up to ${percent(high)} of the time.`)
  for (const [line, count] of [...seen].sort((a, b) => b[1] - a[1])) console.log(`- ${count}x ${line}`)
}
