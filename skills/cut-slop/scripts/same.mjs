#!/usr/bin/env node
/* Did the clean-up change only what it says? Holds the files as they are now against <base>, word for word without the comments.
 *   node same.mjs [--base HEAD] [--root <project>] [--json]
 * Says which files differ in comments and layout alone (then nothing can have changed), which only lost code, which exported
 * names were taken away and are still asked for, and which tests are gone. Exit code 1 when one still is. */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { graphOf, readCode } from './code.mjs'
import { fail, parseArgs, projectTypeScript } from './shared.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['json'], values: ['root', 'base'] })
const asked = resolve(args.root ?? '.'), base = args.base ?? 'HEAD'
const run = (...words) => spawnSync('git', ['-C', asked, '-c', 'core.quotepath=off', ...words], { encoding: 'utf8', maxBuffer: 1 << 28 })
const root = run('rev-parse', '--show-toplevel').stdout?.trim()
if (!root) fail(`${asked} is not in a git repository, and there is nothing to compare with`)
if (run('rev-parse', '--verify', '--quiet', `${base}^{commit}`).status !== 0) fail(`git knows no ${base}`)
const ts = projectTypeScript(root)
const CODE = /\.[cm]?[jt]sx?$/u
const rows = run('diff', '--name-status', '--no-renames', '--no-ext-diff', '-z', base, '--').stdout.split('\0').filter(Boolean), files = []
for (let i = 0; i + 1 < rows.length; i += 2) files.push({ how: rows[i], file: rows[i + 1] })
for (const file of run('ls-files', '--others', '--exclude-standard', '-z', '--full-name').stdout.split('\0').filter(Boolean)) files.push({ how: 'A', file })
if (files.length === 0) { console.log(`Nothing differs from ${base}.`); process.exit(0) }

/** The words of the code in order, the names it gives out and the tests it holds. */
function read(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, /x$/u.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const words = [], made = new Set(), tests = []
  const walk = (node) => {
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return
    const out = (one) => one.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)
    if (ts.isVariableStatement(node) && out(node)) for (const one of node.declarationList.declarations) if (ts.isIdentifier(one.name)) made.add(one.name.text)
    if (node.name && ts.isIdentifier(node.name) && out(node)) made.add(node.name.text)
    if (ts.isExportSpecifier(node)) made.add(node.name.text)
    if (ts.isCallExpression(node) && /^(?:it|test)(?:\.\w+)*$/u.test(node.expression.getText(source)) && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) tests.push(node.arguments[0].text)
    const inner = node.getChildren(source)
    if (inner.length === 0) { const word = node.getText(source); if (word.trim() !== '') words.push(ts.isJsxText(node) ? word.replaceAll(/\s+/gu, ' ').trim() : word) } else inner.forEach(walk)
  }
  walk(source)
  // A comma before a closing bracket is layout.
  return { words: words.filter((word, i) => !(word === ',' && /^[)\]}]$/u.test(words[i + 1] ?? ''))), made, tests, broken: (source.parseDiagnostics?.length ?? 0) > 0 }
}
/** Comments that a tool obeys: without them something else happens, though the code is the same. */
const ORDER = /@ts-(?:ignore|expect-error|nocheck|check)|(?:eslint|oxlint|tslint|stylelint)-(?:disable|enable)[\w-]*|(?:biome|prettier|deno-lint|knip|fallow)-ignore[\w-]*|(?:istanbul|c8|v8) ignore|@(?:vitest|jest)-environment|@jsx\w*|@vite-ignore|webpack\w+:|[#@]__(?:PURE|NO_SIDE_EFFECTS)__|<reference |@(?:license|preserve|internal|public|deprecated)\b|noinspection/gu
const orders = (text) => { const all = new Map(); for (const [one] of text.matchAll(ORDER)) all.set(one, (all.get(one) ?? 0) + 1); return all }
const obeyed = []
/** Every word that is left was there before, in the same order. */
const onlyLess = (before, after) => { let i = 0; for (const word of before) if (word === after[i]) i += 1; return i === after.length }
const less = []
const only = [], code = [], gone = [], other = [], broken = [], lostTests = [], newTests = []
let linesOut = 0, linesIn = 0
for (const row of run('diff', '--numstat', '--no-renames', '--no-ext-diff', base, '--').stdout.split('\n').filter(Boolean)) { const [a, b] = row.split('\t'); linesIn += Number(a) || 0; linesOut += Number(b) || 0 }
for (const { how, file } of files) {
  const path = join(root, file)
  if (!CODE.test(file)) { other.push(file); continue }
  const before = how === 'A' ? null : read(file, run('show', `${base}:${file}`).stdout), after = existsSync(path) ? read(file, readFileSync(path, 'utf8')) : null
  if (after?.broken) broken.push(file)
  if (how !== 'A' && after !== null) { const now = orders(readFileSync(path, 'utf8')); for (const [one, count] of orders(run('show', `${base}:${file}`).stdout)) if ((now.get(one) ?? 0) < count) obeyed.push({ one, file, gone: count - (now.get(one) ?? 0) }) }
  for (const name of before?.made ?? []) if (!after?.made.has(name)) gone.push({ name, file })
  for (const title of before?.tests ?? []) if (!after?.tests.includes(title)) lostTests.push({ title, file })
  for (const title of after?.tests ?? []) if (!before?.tests.includes(title)) newTests.push({ title, file })
  if (before !== null && after !== null && before.words.length === after.words.length && before.words.every((word, i) => word === after.words[i])) only.push(file)
  else if (before !== null && after !== null && onlyLess(before.words, after.words)) less.push({ file, gone: before.words.length - after.words.length })
  else code.push({ file, before: before?.words.length ?? 0, after: after?.words.length ?? 0 })
}
// Still asked for: by an import that leads to the file it left, or by name in a file that is no code.
const graph = gone.length > 0 ? graphOf(ts, readCode(root, { tests: true })) : new Map()
const left = new Set(gone.map(({ file }) => file))
/** Does the file make the name itself, now? Then it came to no harm. */
const now = new Map(), given = (file, name) => { if (!now.has(file)) now.set(file, existsSync(join(root, file)) ? read(file, readFileSync(join(root, file), 'utf8')).made : new Set()); return now.get(file).has(name) }
const still = gone.flatMap(({ name, file }) => {
  // `export * from` hands a name on without saying it: whoever asks there asks here.
  const doors = new Set([file])
  for (const door of doors) for (const [from, list] of graph) if (list.some((edge) => edge.to === door && edge.names.length === 0)) doors.add(from)
  const at = [...graph].flatMap(([from, list]) => list.filter((edge) => doors.has(edge.to) && edge.names.includes(name) && !given(edge.to, name)).map(({ line }) => `${from}:${line}`))
  if (name.length > 3) at.push(...spawnSync('git', ['-C', root, 'grep', '-nwF', '--untracked', '-e', name, '--', '*.json', '*.yml', '*.yaml', '*.html', '*.sh', '*.toml', '*.service', 'Dockerfile*'], { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout.split('\n').filter((row) => row !== '' && !/lock/u.test(row.split(':')[0])).filter(() => /[a-z][A-Z]|_/u.test(name)).map((row) => row.slice(0, 120)))
  return at.length > 0 ? [{ name, file, at: at.slice(0, 5), count: at.length }] : []
})
/** A file that is gone altogether leaves imports that lead nowhere, which no name shows. */
const nowhere = [...left].filter((file) => !existsSync(join(root, file)))
if (args.json) console.log(JSON.stringify({ base, linesOut, linesIn, onlyComments: only, ordersGone: obeyed, onlyTakenOut: less, codeChanged: code, notRead: other, broken, gone, stillNamed: still, testsGone: lostTests, testsNew: newTests }, null, 1))
else {
  const list = (title, all, line, most = 15) => { if (all.length > 0) console.log(`\n## ${title}: ${all.length}\n${all.slice(0, most).map(line).join('\n')}${all.length > most ? `\n- and ${all.length - most} more (--json)` : ''}`) }
  console.log(`${files.length} file${files.length === 1 ? '' : 's'} against ${base}: ${linesOut} lines out, ${linesIn} in.`)
  if (only.length > 0) console.log(`\n${only.length} differ${only.length === 1 ? 's' : ''} in comments and layout only: the code is the same, word for word.`)
  list('Comments a tool obeys that are gone: these are not only words', obeyed, ({ one, file, gone }) => `- ${one}${gone > 1 ? ` ${gone}x` : ''} (${file})`)
  list('Cannot be read any more (syntax error)', broken, (file) => `- ${file}`)
  list('Taken away and still asked for', still, ({ name, file, at, count }) => `- ${name} (was in ${file}), ${count}x: ${at.join(', ')}`)
  if (nowhere.length > 0) console.log(`\n${nowhere.length} file${nowhere.length === 1 ? ' is' : 's are'} gone: only the type check shows who still imports ${nowhere.length === 1 ? 'it' : 'them'}.`)
  list('Only taken out, not a word written: right if nobody needed it', less, ({ file, gone }) => `- ${file}: ${gone} words fewer`)
  list('New or changed code: the tests answer for these', code, ({ file, before, after }) => `- ${file}: ${before} words, now ${after}`)
  list('Tests that are gone: name for each what catches its fault now', lostTests, ({ title, file }) => `- "${title}" (${file})`)
  list('Tests that are new or have another name', newTests, ({ title, file }) => `- "${title}" (${file})`, 8)
  list('Not read, look yourself', other, (file) => `- ${file}`)
}
process.exitCode = still.length + broken.length > 0 ? 1 : 0
