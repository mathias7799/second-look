#!/usr/bin/env node
/* Where the work hurts, from the history: files that are changed again and again, mended again and again, and files far apart
 * that cannot be changed one without the other.
 *   node hot.mjs [--root <repo>] [--since "6 months ago"] [--json] */
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { lineCount, partsOf, readCode } from './code.mjs'
import { fail, parseArgs } from './shared.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['json'], values: ['root', 'since', 'top'] })
const root = resolve(args.root ?? '.'), top = Number(args.top ?? 12)
let log
try { log = execFileSync('git', ['-C', root, '-c', 'core.quotepath=off', 'log', '--no-merges', '--relative', '--name-only', '--format=%x00%s', `--since=${args.since ?? '6 months ago'}`], { encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] }) } catch { fail(`${root} has no git history to read`) }
const MEND = /^(?:fix|hotfix|bugfix|revert)\b|\b(?:fix(?:es|ed)?|bug|regression|broken|crash|revert)\b/iu
/** As in a format, a rename or an upgrade: it says nothing about what belongs together. */
const WIDE = 30
const code = readCode(root), partOf = partsOf(code)
const commits = log.split('\0').slice(1).map((block) => { const [subject, ...rest] = block.split('\n'); return { mend: MEND.test(subject), files: rest.filter((file) => code.files.has(file)) } }).filter(({ files }) => files.length > 0)
if (commits.length === 0) fail('no commits that touch code in that time: give an earlier --since')
const files = new Map(), pairs = new Map()
for (const { mend, files: list } of commits) {
  for (const file of list) { const one = files.get(file) ?? { file, changes: 0, mends: 0 }; one.changes += 1; if (mend) one.mends += 1; files.set(file, one) }
  if (list.length > WIDE) continue
  list.forEach((a, i) => { for (const b of list.slice(i + 1)) { const key = [a, b].sort().join('\n'); pairs.set(key, (pairs.get(key) ?? 0) + 1) } })
}
const hot = [...files.values()].map((one) => ({ ...one, lines: lineCount(code.files.get(one.file)) })).map((one) => ({ ...one, heat: one.changes * Math.sqrt(one.lines) })).sort((a, b) => b.heat - a.heat)
/** At least five times, and in most of the changes of the one that changes less. */
const tied = [...pairs].map(([key, times]) => { const [a, b] = key.split('\n'); const least = Math.min(files.get(a).changes, files.get(b).changes); return { a, b, times, of: least, share: times / least, across: partOf(a) !== partOf(b) } })
  .filter(({ times, share }) => times >= 5 && share >= 0.6)
  // One that names the other is tied for a reason that can be seen.
  .map((one) => { const says = (x, y) => code.files.get(x).includes(y.split('/').at(-1).replace(/\.\w+$/u, '')); return { ...one, seen: says(one.a, one.b) || says(one.b, one.a) } })
  .sort((x, y) => Number(x.seen) - Number(y.seen) || Number(y.across) - Number(x.across) || y.times - x.times)
if (args.json) console.log(JSON.stringify({ commits: commits.length, hot: hot.slice(0, 100), tied }, null, 1))
else {
  const mends = commits.filter(({ mend }) => mend).length
  console.log(`${commits.length} commits that touch code, ${mends} of them mends.${commits.length < 60 ? ' That is little to go by.' : ''}\n\n## Changed most, for their size\n${hot.slice(0, top).map(({ file, changes, mends: m, lines }) => `- ${file}: ${changes} changes, ${m} mends, ${lines} lines`).join('\n')}`)
  const sore = hot.filter(({ changes }) => changes >= 5).sort((a, b) => b.mends / b.changes - a.mends / a.changes || b.mends - a.mends).filter(({ mends: m, changes }) => m >= 3 && m / changes > mends / commits.length * 1.3)
  if (sore.length > 0) console.log(`\n## Mended more than changed\n${sore.slice(0, top).map(({ file, changes, mends: m }) => `- ${file}: ${m} of ${changes} changes were mends`).join('\n')}`)
  const hidden = tied.filter(({ seen }) => !seen)
  console.log(`\n## Changed together, with nothing in the code to say so: ${hidden.length}\nOften one thing written in two places, or a rule both know.\n${hidden.slice(0, top).map(({ a, b, times, of, across }) => `- ${a} and ${b}: ${times} of ${of} times${across ? ', in two parts' : ''}`).join('\n')}${hidden.length > top ? `\n- and ${hidden.length - top} more (--json)` : ''}`)
}
