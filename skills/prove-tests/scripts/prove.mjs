#!/usr/bin/env node
/* Breaks the code on purpose, one small change at a time, and says which breaks no test noticed.
 *   node prove.mjs --cmd "npx vitest run src/price.test.ts" --files src/price.ts
 *   node prove.mjs --cmd "npm test -- price" --diff origin/main          only lines changed since then
 *     [--max 25] how many breaks to try, spread over the code   [--timeout <seconds>] for each run   [--list] only name them
 *     [--jobs 4] so many copies side by side; only when the tests share no port, database or folder outside the project
 * All of it happens in a copy of the project in the temporary folder. The project itself is read and never written to, so
 * work can go on in it meanwhile. */
import { execFileSync, spawn } from 'node:child_process'
import { readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { QUIET, copyOf } from './copy.mjs'
import { fail, parseArgs, projectTypeScript, whole } from './shared.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['json', 'list'], values: ['cmd', 'files', 'diff', 'max', 'timeout', 'root', 'jobs'] })
const root = realpathSync(resolve(args.root ?? '.'))
if (args.cmd === undefined && !args.list) fail('--cmd "<command that runs the tests for this code>" is needed', { help: true })
if (args.files === undefined && args.diff === undefined) fail('say what to break: --files a.ts,b.ts or --diff <git ref>', { help: true })
const max = whole(args, 'max', 25), seconds = whole(args, 'timeout', undefined), jobs = whole(args, 'jobs', 1)
const ts = projectTypeScript(root)
const K = ts.SyntaxKind
const git = (...words) => { try { return execFileSync('git', ['-C', root, '-c', 'core.quotepath=off', ...words], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }) } catch (error) { return fail(`git said: ${String(error.stderr || error.message).trim()}`) } }
const CODE = /\.[cm]?[jt]sx?$/u, NOT = /(?:\.(?:test|spec|d)\.[cm]?[jt]sx?$)|(?:^|\/)__tests__\//u

/** File to its changed line numbers, or null for all of them. */
function targets() {
  if (args.files !== undefined) return new Map(args.files.split(',').map((file) => {
    const path = resolve(root, file.trim())
    if (!CODE.test(path)) fail(`${file} is not a TypeScript or JavaScript file. For a component file, move what decides something into one and break that`)
    if (statSync(path, { throwIfNoEntry: false })?.isFile() !== true) fail(`no such file: ${file}`)
    return [path, null]
  }))
  const out = new Map()
  let lines = null
  for (const line of git('diff', '-U0', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', '--relative', args.diff, '--').split('\n')) {
    if (line.startsWith('+++ ')) {
      // git ends a name that has a space in it with a tab.
      const file = line.slice(6).replace(/\t$/u, '')
      const code = line !== '+++ /dev/null' && CODE.test(file) && !NOT.test(file)
      lines = code ? new Set() : null
      if (code) out.set(resolve(root, file), lines)
    }
    const hunk = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/u.exec(line)
    if (hunk && lines !== null) for (let n = 0; n < Number(hunk[2] ?? 1); n += 1) lines.add(Number(hunk[1]) + n)
  }
  // A new file git has not been told about is changed code too, all of it.
  for (const file of git('ls-files', '--others', '--exclude-standard').split('\n').filter(Boolean)) if (CODE.test(file) && !NOT.test(file)) out.set(resolve(root, file), null)
  return out
}

const SWAP = new Map([
  [K.LessThanToken, '<='], [K.LessThanEqualsToken, '<'], [K.GreaterThanToken, '>='], [K.GreaterThanEqualsToken, '>'],
  [K.EqualsEqualsEqualsToken, '!=='], [K.ExclamationEqualsEqualsToken, '==='], [K.EqualsEqualsToken, '!='], [K.ExclamationEqualsToken, '=='],
  [K.AmpersandAmpersandToken, '||'], [K.BarBarToken, '&&'], [K.PlusToken, '-'], [K.MinusToken, '+'], [K.AsteriskToken, '/'], [K.SlashToken, '*'],
])

const read = new Map()
function breaksIn(file, only) {
  const text = readFileSync(file, 'utf8')
  read.set(file, text)
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, /x$/u.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const out = []
  const put = (node, to, what) => {
    const start = node.getStart(source)
    const line = source.getLineAndCharacterOfPosition(start).line + 1
    if (only === null || only.has(line)) out.push({ file, line, start, end: node.getEnd(), to, what })
  }
  const visit = (node) => {
    // Types, imports and words said to a log are not behaviour a test should hold.
    if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isImportDeclaration(node)) return
    if (ts.isCallExpression(node) && /^(?:console|logger|log)\b/u.test(node.expression.getText(source))) return
    if (ts.isBinaryExpression(node) && SWAP.has(node.operatorToken.kind)) {
      const to = SWAP.get(node.operatorToken.kind)
      const words = node.operatorToken.kind === K.PlusToken && [node.left, node.right].some((side) => ts.isStringLiteralLike(side) || ts.isTemplateExpression(side))
      if (!words) put(node.operatorToken, to, `${node.operatorToken.getText(source)} became ${to}`)
    }
    if (ts.isIfStatement(node)) {
      put(node.expression, 'false', `if (${short(node.expression)}) never taken`)
      put(node.expression, 'true', `if (${short(node.expression)}) always taken`)
    }
    if (ts.isReturnStatement(node) && node.expression !== undefined && node.expression.getText(source) !== 'undefined') put(node.expression, 'undefined', `return ${short(node.expression)} returned nothing`)
    if (ts.isExpressionStatement(node) && (ts.isCallExpression(node.expression) || ts.isAwaitExpression(node.expression) || (ts.isBinaryExpression(node.expression) && node.expression.operatorToken.kind === K.EqualsToken))) {
      if (!/^super\b/u.test(node.getText(source))) put(node, ';', `${short(node)} left out`)
    }
    if (node.kind === K.TrueKeyword || node.kind === K.FalseKeyword) put(node, node.kind === K.TrueKeyword ? 'false' : 'true', `${node.getText(source)} flipped`)
    if (ts.isNumericLiteral(node) && !ts.isPropertyAssignment(node.parent?.parent ?? node)) put(node, `(${node.text} + 1)`, `${node.text} became ${Number(node.text) + 1}`)
    ts.forEachChild(node, visit)
  }
  if ((source.parseDiagnostics?.length ?? 0) > 0) fail(`${relative(root, file)} cannot be read as it is: it has a syntax error`)
  const short = (node) => node.getText(source).replace(/\s+/gu, ' ').slice(0, 60)
  visit(source)
  // A break the language does not allow says nothing about the tests.
  return out.filter(({ start, end, to }) => (ts.createSourceFile(file, text.slice(0, start) + to + text.slice(end), ts.ScriptTarget.Latest, false, source.scriptKind).parseDiagnostics?.length ?? 0) === 0)
}

const copies = [], children = new Set()
const stop = (child) => { try { if (child.pid) process.kill(-child.pid, 'SIGKILL') } catch { /* gone already */ } }
process.on('exit', () => { children.forEach(stop); for (const copy of copies) copy.remove() })
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(130))

function run(copy, limitMs) {
  return new Promise((done) => {
    const began = Date.now()
    let tail = ''
    const child = spawn(args.cmd, { cwd: copy.root, shell: true, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...QUIET } })
    children.add(child)
    const keep = (chunk) => (tail = (tail + chunk).slice(-4_000))
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    let late = false
    const timer = setTimeout(() => ((late = true), stop(child)), limitMs)
    child.on('close', (code) => (clearTimeout(timer), children.delete(child), done({ ok: code === 0 && !late, late, ms: Date.now() - began, tail })))
  })
}

/** Spread over the whole list, so a limit does not mean only the top of the first file. */
const spread = (list, count) => (list.length <= count ? list : Array.from({ length: count }, (_, index) => list[Math.floor((index * list.length) / count)]))

const everything = [...targets()].flatMap(([file, lines]) => breaksIn(file, lines))
if (everything.length === 0) fail('nothing to break there: no code in those files or lines')
const chosen = spread(everything, max)
if (args.list) {
  for (const { file, line, what } of chosen) console.log(`${relative(root, file)}:${line} ${what}`)
  process.exit(0)
}
try { for (let i = 0; i < Math.min(jobs, chosen.length); i += 1) copies.push(copyOf(root)) } catch (error) { fail(error.message) }
const inCopy = (copy, file) => join(copy.root, relative(root, file))
for (const copy of copies) for (const { file } of chosen) if (readFileSync(inCopy(copy, file), 'utf8') !== read.get(file)) fail(`${relative(root, file)} was changed just now. Start again`)

const before = await run(copies[0], (seconds ?? 600) * 1_000)
if (!before.ok) fail(`The tests fail in a copy of the project before anything is broken, so nothing can be proved. If they pass in the project itself, they need something the copy lacks (it has no .git, and no caches):\n${before.tail.slice(-1_500)}`)
const limit = seconds !== undefined ? seconds * 1_000 : Math.max(20_000, before.ms * 4 * copies.length)
if (!args.json) console.log(`${chosen.length} of ${everything.length} possible breaks, about ${Math.ceil((chosen.length * before.ms) / 60_000 / copies.length)} min, in a copy of the project.\n`)

const results = new Array(chosen.length)
let next = 0
await Promise.all(copies.map(async (copy) => {
  while (next < chosen.length) {
    const index = next++, item = chosen[index], at = inCopy(copy, item.file), text = readFileSync(at, 'utf8')
    writeFileSync(at, text.slice(0, item.start) + item.to + text.slice(item.end))
    const { ok, late } = await run(copy, limit)
    writeFileSync(at, text)
    results[index] = { file: relative(root, item.file), line: item.line, what: item.what, noticed: !ok, hung: late }
    if (!args.json) process.stderr.write(ok ? 'S' : '.')
  }
}))
// A test that fails by itself now and then looks like one that notices.
const after = await Promise.all(copies.map((copy) => run(copy, limit)))
const unsteady = after.some(({ ok }) => !ok)
const missed = results.filter(({ noticed }) => !noticed)
// A statement taken out, or a branch never taken, and nothing noticed: no test needs that line. One finding, with what else slipped by there.
const blind = []
for (const one of missed) if (/ (?:left out|never taken)$/u.test(one.what) && !blind.some((other) => other.file === one.file && other.line === one.line)) blind.push({ file: one.file, line: one.line, what: one.what, more: missed.filter((other) => other !== one && other.file === one.file && other.line === one.line).length })
const single = missed.filter(({ file, line }) => !blind.some((one) => one.file === file && one.line === line))
if (args.json) console.log(JSON.stringify({ tried: results.length, possible: everything.length, noticed: results.length - missed.length, unsteady, blind, missed }, null, 1))
else {
  console.log(`\n\nNoticed ${results.length - missed.length} of ${results.length}.${everything.length > results.length ? ` ${everything.length - results.length} more were not tried (--max ${everything.length} tries all).` : ''}`)
  if (blind.length > 0) console.log(`\nNo test needs these lines. Taken out, all stays green:\n${blind.map(({ file, line, what, more }) => `- ${file}:${line} ${what}${more > 0 ? `, and ${more} more break${more === 1 ? '' : 's'} there went by` : ''}`).join('\n')}`)
  if (single.length > 0) console.log(`\nNo test noticed these smaller changes:\n${single.map(({ file, line, what }) => `- ${file}:${line} ${what}`).join('\n')}`)
  if (missed.length > 0) console.log('\nSome may change nothing anybody could see. Judge each before writing a test for it.')
  if (unsteady) console.log(`\nDO NOT TRUST THIS COUNT: with nothing broken the tests failed too, at the end. ${copies.length > 1 ? 'They may get in each other\'s way: try again without --jobs. If they still do, they' : 'They'} are flaky, and some of what was "noticed" was not. Measure them with flake.mjs first.`)
}
