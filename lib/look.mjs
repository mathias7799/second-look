/* The look itself: the whole project, or what a branch wrote. */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { byPath, collect, git, home } from './collect.mjs'
import { KINDS } from './kinds.mjs'
import { openMemory } from './memory.mjs'

const paint = (code) => (text) => (process.stdout.isTTY && !process.env.NO_COLOR ? `\u001B[${code}m${text}\u001B[0m` : String(text))
export const bold = paint(1), dim = paint(2), warm = paint(33)
export const place = ({ file, line, end }) => `${file}:${line}${end > line ? `-${end}` : ''}`
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`

/** The branch everybody else works on. */
export function baseOf(root, wanted) {
  const there = (ref) => git(root, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`) !== null
  if (wanted !== undefined) { if (!there(wanted)) { console.error(`git knows no ${wanted}`); process.exit(2) } return wanted }
  const head = git(root, 'symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD')?.trim().replace('refs/remotes/', '')
  const base = [head, 'origin/main', 'origin/master', 'main', 'master'].find((ref) => ref && there(ref))
  const sameAsHead = base !== undefined && git(root, 'rev-parse', base) === git(root, 'rev-parse', 'HEAD')
  return base === undefined || sameAsHead ? 'HEAD' : base
}

/** How often each file was changed lately: trouble in code nobody touches can wait. */
function heat(root) {
  const times = new Map()
  for (const file of (git(root, 'log', '--since=6 months ago', '--no-merges', '--name-only', '--format=', '-n', '3000') ?? '').split('\n')) if (file !== '') times.set(file, (times.get(file) ?? 0) + 1)
  return (file) => 1 + Math.min(1, (times.get(file) ?? 0) / 12)
}

export const shownAs = ({ id, kind, file, what, tool, code }) => ({ id, kind, file, what: what.slice(0, 160), tool, code })
/** Everything in the checkout as it is now, in one word. Null without git. */
function stateOf(root) {
  const head = git(root, 'rev-parse', 'HEAD'), diff = git(root, 'diff', 'HEAD', '--no-ext-diff'), others = git(root, 'ls-files', '--others', '--exclude-standard', '-z')
  if (head === null || diff === null || others === null) return null
  const hash = createHash('sha256').update(head).update(diff)
  for (const file of others.split('\0').filter(Boolean)) { hash.update(file); try { hash.update(readFileSync(join(root, file))) } catch { /* a folder or a broken link */ } }
  return hash.digest('hex').slice(0, 16)
}

/** Everything found, sorted into what to open first, the rest, and what this project keeps. */
export async function take(root, { base = null, tools, version, quiet = false }) {
  const memory = openMemory(root), scope = base === null ? 'whole' : git(root, 'merge-base', base, 'HEAD')?.trim() ?? base
  // Nothing was touched since the last look: what it saw still stands.
  const state = stateOf(root), last = memory.last(), same = state !== null && !quiet && last?.version === version && last.scope === scope && last.state === state
  const { found, problems, ran } = same ? { found: last.found, problems: last.problems, ran: last.ran } : await collect(root, { base, tools })
  const out = new Set(memory.settings.leaveOut), warmth = heat(root)
  const all = found.filter(({ kind, file }) => !out.has(kind) && ![...out].some((path) => path.includes('/') && file.startsWith(path)))
  // A glance in passing teaches nothing: it did not run every tool.
  const lessons = quiet ? { done: [], back: [] } : memory.learn(all, { version, scope, ran })
  const learned = openMemory(root), open = [], kept = [], folded = []
  for (const one of all) {
    const decision = learned.kept(one), fold = decision === null ? learned.folded(one) : null
    one.odds = learned.odds(one.kind)
    one.score = one.odds * one.weight * warmth(one.file) * (KINDS[one.kind].fault ? 1.25 : 1)
    if (learned.changedSince(one)) one.note = `was kept, and the code has changed since${learned.changedSince(one).why ? `: "${learned.changedSince(one).why}"` : ''}`
    else if (learned.latest.get(one.id)?.verdict === 'done') one.note = 'was fixed before, and is back'
    if (decision !== null) kept.push({ ...one, decision }); else if (fold !== null) folded.push({ ...one, fold }); else open.push(one)
  }
  open.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
  return { memory: learned, lessons, open, kept, folded, problems, scope, keepFor: { version, scope, state, found, problems, ran }, shownBefore: last?.scope === scope ? last.shown : [] }
}

/** The first ones, and never more than two of a kind: the third of a kind teaches less than the first of another. */
export function firstOf(open, most) {
  const times = new Map(), first = []
  for (const one of open) {
    const seen = times.get(one.kind) ?? 0
    if (seen >= 2 || first.length >= most || first.some(({ file, line }) => file === one.file && line === one.line && !file.endsWith('package.json'))) continue
    first.push(one)
    times.set(one.kind, seen + 1)
  }
  return first
}

export default async function look({ command, words, options, root, version }) {
  const branch = command === 'branch', base = branch ? baseOf(root, words[0] ?? options.base) : null, started = Date.now()
  if (branch && git(root, 'rev-parse', 'HEAD') === null) { console.error('second-look branch needs a git repository with a commit in it'); process.exit(2) }
  const { memory, lessons, open, kept, folded, problems, keepFor } = await take(root, { base, version })
  const first = options.all ? open : firstOf(open, 10), seconds = Math.max(1, Math.round((Date.now() - started) / 1000))
  // One of the folded each day, so that a habit is asked about again.
  const again = !branch && folded.length > 0 ? folded[Math.floor(Date.now() / 86_400_000) % folded.length] : null
  memory.remember({ ...keepFor, shown: [...first, ...(again ? [again] : [])].map(shownAs) })
  if (options.json) { console.log(JSON.stringify({ root, base, seconds, first, open, kept, folded, lessons, problems }, null, 1)); return }

  const name = root.split('/').at(-1)
  console.log(`${bold(`Second look: ${name}`)}${branch ? `, only what was written since ${base === 'HEAD' ? 'the last commit' : base}` : ''}`)
  console.log(dim(`${seconds} s, read only. ${plural(open.length, 'finding')}${kept.length + folded.length > 0 ? `, ${kept.length + folded.length} more that this project keeps` : ''}. Each is a place to open, not a verdict.`))
  if (memory.rules.trim() !== '') console.log(dim(`What holds here: ${memory.path('rules.md').slice(root.length + 1)}`))
  if (lessons.done.length > 0) console.log(`\n${plural(lessons.done.length, 'finding')} from last time ${lessons.done.length === 1 ? 'is' : 'are'} gone. Noted.`)
  for (const { id, what, kind } of lessons.back) console.log(warm(`\nBack again: ${id} ${what.slice(0, 80)}. ${KINDS[kind].fault ? 'It was fixed before.' : 'It was taken out and put back, so it is left alone from now on. second-look open brings it back.'}`))

  if (open.length === 0) console.log(`\nNothing to open${branch ? ' in what this branch wrote' : ''}. The tools see names, copies and shapes. They cannot tell whether the code does the right thing.`)
  else {
    console.log(`\n${bold(options.all ? 'All of it, the likeliest first' : 'Open these first')}`)
    for (const one of first) {
      const { title, ask, skill } = KINDS[one.kind]
      console.log(`\n  ${warm(one.id)}  ${bold(title)}\n         ${place(one)}\n         ${one.what.slice(0, 260)}\n         ${dim(`${ask} [${skill}]`)}${one.note ? `\n         ${warm(`It ${one.note}.`)}` : ''}`)
    }
    const rest = new Map()
    for (const one of open) if (!first.includes(one)) rest.set(one.kind, (rest.get(one.kind) ?? 0) + 1)
    if (rest.size > 0) console.log(`\n${bold('And')}\n${[...rest].map(([kind, count]) => `  ${String(count).padStart(4)}  ${KINDS[kind].title}  ${dim(`second-look show ${kind}`)}`).join('\n')}`)
  }
  if (folded.length > 0) {
    const why = new Map()
    for (const { kind, fold } of folded) { const key = `${KINDS[kind].title}: ${fold}`; why.set(key, (why.get(key) ?? 0) + 1) }
    console.log(`\n${bold('Folded away, because of what you decided')}\n${[...why].map(([key, count]) => `  ${String(count).padStart(4)}  ${key}`).join('\n')}`)
    if (again) console.log(dim(`  Still so? ${again.id} ${place(again)} ${again.what.slice(0, 100)}`))
  }
  for (const { name: tool, problem } of problems) console.log(`\n${warm('Not looked at')} (${tool}): ${problem.includes('reads code with TypeScript') ? `it reads code with TypeScript and found none. This puts one beside the tool and leaves the project alone:\n  npm install --prefix "${home}" --no-save typescript@6` : problem}`)
  console.log(dim(`\nIntentional? second-look keep <id> "why". Fixed ones are noticed by themselves.${keepFor.ran.length === 0 ? '' : ' Not looked at by any tool: whether the pages work, whether the tests notice a broken line, and the rules of your product.'}${byPath ? `\nsecond-look is short for: ${byPath}` : ''}`))
}
