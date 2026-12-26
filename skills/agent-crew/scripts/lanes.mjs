#!/usr/bin/env node
/* Which tasks can be worked on at the same time? Holds a plan against the code and its history.
 *   node lanes.mjs plan.json [--root <repo>] [--since "1 year ago"] [--json]
 * plan.json names each task and what it will change, as paths, folders or globs:
 *   { "faster search": ["src/search/**"], "new invoice mail": ["src/mail/invoice.ts", "src/i18n"] }
 * Two tasks clash when they change the same file, or files that history shows are changed together. */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, normalize, resolve } from 'node:path'
import { graphOf, readCode } from './code.mjs'
import { fail, findTypeScript, parseArgs } from './shared.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['json'], values: ['root', 'since'] })
const root = resolve(args.root ?? '.')
if (args._[0] === undefined) fail('give the plan', { help: true })
let plan
try { plan = JSON.parse(readFileSync(args._[0], 'utf8')) } catch (error) { fail(`${args._[0]} is not a plan that can be read: ${error.message}`, { help: true }) }
if (plan === null || typeof plan !== 'object' || Array.isArray(plan) || Object.keys(plan).length === 0) fail(`${args._[0]} must name tasks, each with its paths`, { help: true })
const git = (...a) => execFileSync('git', ['-C', root, '-c', 'core.quotepath=off', ...a], { encoding: 'utf8', maxBuffer: 1 << 30 })
let tracked
try { tracked = git('ls-files').split('\n').filter(Boolean) } catch { fail(`${root} is not a git repository, and the history is what this reads`) }

/** A commit this wide is a rename, a format or a merge of everything: it says nothing about what belongs together. */
const WIDE = 30
/** Changed together in at least a third of the commits, and often enough not to be chance. */
const SHARE = 1 / 3, TIMES = 4
/** Made by a tool from the rest: whoever comes last makes them again. */
const MADE = /(?:^|\/)(?:pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock|go\.sum|composer\.lock|Gemfile\.lock)$|(?:^|\/)(?:generated|__generated__|__snapshots__)\/|\.(?:gen|generated)\.\w+$|\.snap$/u

const globOf = (glob) => new RegExp(`^${glob.replace(/^\.\//u, '').replaceAll(/[.+^$()|[\]\\]/gu, '\\$&').replaceAll(/\{([^}]*)\}/gu, (_, list) => `(?:${list.replaceAll(',', '|')})`).replaceAll('**/', '\u0001').replaceAll('**', '\u0002').replaceAll('*', '[^/]*').replaceAll('?', '[^/]').replaceAll('\u0001', '(?:.*/)?').replaceAll('\u0002', '.*')}(?:/.*)?$`, 'u')
const tasks = Object.entries(plan).map(([name, wanted]) => {
  if (!Array.isArray(wanted) || wanted.length === 0) fail(`"${name}" says nothing about what it changes: give a list of paths`)
  const files = new Set(), unknown = []
  for (const one of wanted) {
    const pattern = globOf(one), hits = tracked.filter((file) => pattern.test(file))
    if (hits.length === 0) unknown.push(one)
    for (const hit of hits) files.add(hit)
    if (hits.length === 0 && !/[*?{]/u.test(one)) files.add(normalize(one))
  }
  return { name, files, unknown }
})

/* ---- what history says goes together */
const commits = git('log', '--no-merges', '--name-only', '--format=%x00', `--since=${args.since ?? '1 year ago'}`).split('\0').map((block) => block.split('\n').filter(Boolean)).filter((list) => list.length > 1 && list.length <= WIDE)
const alone = new Map(), pairs = new Map()
const planned = new Set(tasks.flatMap(({ files }) => [...files]))
for (const list of commits) for (const file of list) {
  if (!planned.has(file)) continue
  alone.set(file, (alone.get(file) ?? 0) + 1)
  const beside = pairs.get(file) ?? new Map()
  for (const other of list) if (other !== file) beside.set(other, (beside.get(other) ?? 0) + 1)
  pairs.set(file, beside)
}
const here = new Set(tracked)
for (const task of tasks) {
  task.pulls = new Map()
  for (const file of task.files) for (const [other, times] of pairs.get(file) ?? []) {
    if (task.files.has(other) || !here.has(other) || times < TIMES || times / alone.get(file) < SHARE) continue
    const known = task.pulls.get(other)
    if (known === undefined || known.share < times / alone.get(file)) task.pulls.set(other, { from: file, times, of: alone.get(file), share: times / alone.get(file) })
  }
}

/* ---- who builds on whom */
const CODE = /\.[cm]?[jt]sx?$/u
const target = (from, spec) => {
  if (!spec.startsWith('.')) return null
  const at = normalize(join(dirname(from), spec)).replace(/\.[cm]?js$/u, '')
  return [spec.endsWith('.js') ? `${at}.js` : at, `${at}.ts`, `${at}.tsx`, `${at}.js`, `${at}.jsx`, `${at}.mjs`, `${at}/index.ts`, `${at}/index.tsx`, `${at}/index.js`].find((file) => here.has(file)) ?? null
}
const ts = findTypeScript(root)
/** With TypeScript also what leads through an alias or a package of the workspace. */
const graph = ts === null ? null : graphOf(ts, readCode(root))
for (const task of tasks) {
  task.uses = new Set()
  if (graph !== null) for (const file of task.files) for (const { to } of graph.get(file) ?? []) if (!task.files.has(to)) task.uses.add(to)
  for (const file of task.files) {
    if (!CODE.test(file) || !existsSync(join(root, file))) continue
    for (const match of readFileSync(join(root, file), 'utf8').matchAll(/\b(?:from|import|require\()\s*\(?['"]([^'"]+)['"]/gu)) {
      const hit = target(file, match[1])
      if (hit !== null && !task.files.has(hit)) task.uses.add(hit)
    }
  }
}

const clashes = [], order = []
tasks.forEach((a, index) => {
  for (const b of tasks.slice(index + 1)) {
    const same = [...a.files].filter((file) => b.files.has(file) && !MADE.test(file))
    const drawn = [...a.pulls].filter(([file]) => !MADE.test(file) && (b.files.has(file) || b.pulls.has(file))).map(([file, why]) => ({ file, a: why, b: b.pulls.get(file) ?? null }))
    drawn.push(...[...b.pulls].filter(([file]) => !MADE.test(file) && a.files.has(file)).map(([file, why]) => ({ file, a: null, b: why })))
    if (same.length > 0 || drawn.length > 0) clashes.push({ a: a.name, b: b.name, same, drawn })
  }
  for (const b of tasks) {
    if (a === b) continue
    const shared = [...a.uses].filter((file) => b.files.has(file))
    if (shared.length > 0) order.push({ first: b.name, then: a.name, through: shared })
  }
})

/* ---- lanes: whoever clashes goes behind one another, the rest side by side */
const lanes = []
const joined = new Map(tasks.map(({ name }) => [name, name]))
const head = (name) => (joined.get(name) === name ? name : head(joined.get(name)))
for (const { a, b } of clashes) joined.set(head(b), head(a))
for (const { name } of tasks) {
  const lane = lanes.find(({ key }) => key === head(name))
  if (lane === undefined) lanes.push({ key: head(name), tasks: [name] })
  else lane.tasks.push(name)
}
for (const lane of lanes) {
  // Inside a lane, what others build on goes first.
  const inside = order.filter(({ first, then }) => lane.tasks.includes(first) && lane.tasks.includes(then))
  lane.tasks.sort((x, y) => inside.filter(({ first }) => first === y).length - inside.filter(({ first }) => first === x).length)
}
const made = [...new Set(tasks.flatMap(({ files, pulls }) => [...files, ...pulls.keys()].filter((file) => MADE.test(file))))]

if (args.json) console.log(JSON.stringify({ lanes: lanes.map(({ tasks: list }) => list), clashes, order, made, unknown: tasks.filter(({ unknown }) => unknown.length > 0).map(({ name, unknown }) => ({ name, unknown })), commits: commits.length }, null, 1))
else {
  console.log(`${tasks.length} tasks, ${lanes.length} at the same time. Held against ${commits.length} commits.${commits.length < 50 ? ' That is little history: trust the clashes it finds, and not that there are no more.' : ''}${graph === null ? ' No TypeScript found, so only imports by a relative path were followed.' : ''}\n`)
  lanes.forEach(({ tasks: list }, index) => console.log(`${index + 1}. ${list.join(', then ')}`))
  if (clashes.length > 0) console.log(`\n## Why some wait\n${clashes.map(({ a, b, same, drawn }) => `- ${a} / ${b}: ${[...same.slice(0, 4).map((file) => `both change ${file}`), ...drawn.slice(0, Math.max(0, 4 - same.length)).map(({ file, a: x, b: y }) => `${file} goes with ${(x ?? y).from} in ${(x ?? y).times} of ${(x ?? y).of} commits`)].join('; ')}${same.length + drawn.length > 4 ? `; and ${same.length + drawn.length - 4} more` : ''}`).join('\n')}`)
  if (order.length > 0) console.log(`\n## Agree on the shape first\n${order.map(({ first, then, through }) => `- "${then}" imports what "${first}" changes: ${through.slice(0, 3).join(', ')}${through.length > 3 ? ` and ${through.length - 3} more` : ''}`).join('\n')}`)
  const forgotten = tasks.map(({ name, pulls }) => ({ name, list: [...pulls].filter(([file]) => !MADE.test(file)).sort((x, y) => y[1].share - x[1].share).slice(0, 3) })).filter(({ list }) => list.length > 0)
  if (forgotten.length > 0) console.log(`\n## Probably also touched\n${forgotten.map(({ name, list }) => `- ${name}: ${list.map(([file, { times, of }]) => `${file} (${times} of ${of})`).join(', ')}`).join('\n')}`)
  if (made.length > 0) console.log(`\n## Nobody edits, made again after merging\n${made.map((file) => `- ${file}`).join('\n')}`)
  const lost = tasks.filter(({ unknown }) => unknown.length > 0)
  if (lost.length > 0) console.log(`\n## Not in the repository (new, or a slip)\n${lost.map(({ name, unknown }) => `- ${name}: ${unknown.join(', ')}`).join('\n')}`)
}
