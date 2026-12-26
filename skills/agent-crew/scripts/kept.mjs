#!/usr/bin/env node
/* Is everybody's work still there? After merging, squashing or mending conflicts by hand, looks in the result for what each
 * branch wrote, and for what it took away and has come back.
 *   node kept.mjs --in <merged branch> [--base <where the branches started>] [--root <repo>] [--json] <branch> [<branch>...]
 * A line that is gone may have been changed later on purpose. This names them; somebody has to look. */
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fail, parseArgs } from './shared.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['json'], values: ['in', 'base', 'root'] })
if (args._.length === 0 || args.in === undefined) fail('give --in and at least one branch', { help: true })
const root = resolve(args.root ?? '.')
const git = (...a) => { const r = spawnSync('git', ['-C', root, '-c', 'core.quotepath=off', ...a], { encoding: 'utf8', maxBuffer: 1 << 30 }); return r.status === 0 ? r.stdout : null }
const commitOf = (name) => (git('rev-parse', '--verify', '--quiet', `${name}^{commit}`) ?? git('rev-parse', '--verify', '--quiet', `origin/${name}^{commit}`) ?? '').trim()
const result = commitOf(args.in)
if (result === '') fail(`no such branch: ${args.in}`)
const SAME = /^(?:[\s{}()[\];,.]*|(?:else|try|finally|return|break|continue)[\s{};]*|<\/?\w*>)$/u
const texts = new Map()
const linesOf = (file) => {
  if (!texts.has(file)) { const text = git('show', `${result}:${file}`); texts.set(file, text === null ? null : text.split('\n').map((line) => line.trim())) }
  return texts.get(file)
}
const everywhere = new Map()
/** A line that moved to another file is not lost, and one that was there all along proves nothing: which of the two is for eyes to tell. */
const elsewhere = (line) => {
  if (!everywhere.has(line)) everywhere.set(line, git('grep', '-lF', '--max-count=1', '-e', line, result) !== null)
  return everywhere.get(line)
}

const out = []
for (const name of args._) {
  const commit = commitOf(name)
  if (commit === '') fail(`no such branch: ${name}`)
  // A branch that is merged as it was has itself for a common point with the result, so ask where it left the base.
  const start = args.base !== undefined ? (git('merge-base', commitOf(args.base), commit) ?? '').trim() : (git('merge-base', result, commit) ?? '').trim()
  if (start === '' || start === commit) fail(`cannot tell where ${name} started: give --base <the main branch before the merge>`)
  const listed = git('diff', '--name-status', '--no-renames', '--no-ext-diff', '-z', start, commit)
  if (listed === null) fail(`git could not compare ${name} with where it started`)
  const words = listed.split('\0').filter(Boolean), gone = [], back = [], alike = [], unread = []
  let wrote = 0
  for (let i = 0; i + 1 < words.length; i += 2) {
    const file = words[i + 1], now = linesOf(file), patch = git('diff', '--no-color', '--unified=0', '--no-renames', '--no-ext-diff', '--no-textconv', start, commit, '--', `:(top,literal)${file}`) ?? ''
    if (/^(?:Binary files |GIT binary patch)/mu.test(patch)) {
      // Nothing to read line by line: it is there as the branch had it, or it is not.
      if (git('rev-parse', `${result}:${file}`) !== git('rev-parse', `${commit}:${file}`)) unread.push(file)
      continue
    }
    const put = [], taken = [], rows = patch.split('\n')
    let left = 0, line = 0, minus = 0
    for (const row of rows) {
      const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u.exec(row)
      if (left + minus === 0) { if (hunk !== null) { minus = Number(hunk[1] ?? 1); left = Number(hunk[3] ?? 1); line = Number(hunk[2]) } continue }
      const text = row.slice(1).trim()
      if (row.startsWith('-')) { minus -= 1; if (!SAME.test(text)) taken.push({ text, at: line }) }
      else if (row.startsWith('+')) { left -= 1; if (!SAME.test(text)) { put.push({ text, at: line }); wrote += 1 } line += 1 }
    }
    const own = (git('show', `${commit}:${file}`) ?? '').split('\n').map((one) => one.trim())
    const has = new Set(now ?? []), mine = new Set(own), times = (list, text) => list.reduce((sum, one) => sum + (one === text ? 1 : 0), 0), seen = new Set()
    for (const { text, at } of put) {
      if (!has.has(text)) (elsewhere(text) ? alike : gone).push({ file, line: at, text })
      // The branch had it twice and once is left: one of the two is gone, and which cannot be told.
      else if (!seen.has(text) && times(now, text) < times(own, text)) gone.push({ file, line: at, text: `${text}   (there ${times(now, text)}x, the branch had it ${times(own, text)}x)` })
      seen.add(text)
    }
    if (now !== null) for (const { text, at } of taken) if (has.has(text) && !mine.has(text)) back.push({ file, line: at, text })
  }
  out.push({ branch: name, wrote, gone, back, alike, unread })
}
if (args.json) console.log(JSON.stringify(out, null, 1))
else for (const { branch, wrote, gone, back, alike, unread } of out) {
  console.log(`${branch}: ${wrote - gone.length - alike.length} of ${wrote} lines are where the branch put them in ${args.in}.${gone.length + back.length + alike.length + unread.length === 0 ? (wrote === 0 ? ' It wrote no lines that can be looked for.' : ' Nothing lost.') : ''}`)
  const show = (title, list) => { if (list.length > 0) console.log(`  ${title}: ${list.length}\n${list.slice(0, 12).map(({ file, line, text }) => `  - ${file}:${line} ${text.slice(0, 110)}`).join('\n')}${list.length > 12 ? `\n  - and ${list.length - 12} more (--json)` : ''}`) }
  show('written and not there', gone); show('not in that file, though the same line stands in another (moved, or only alike)', alike); show('taken away and back again', back)
  if (unread.length > 0) console.log(`  not text, and not as the branch had it: ${unread.join(', ')}`)
}
process.exitCode = out.some(({ gone, back, alike, unread }) => gone.length + back.length + alike.length + unread.length > 0) ? 1 : 0
