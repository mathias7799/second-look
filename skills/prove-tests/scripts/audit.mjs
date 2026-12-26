#!/usr/bin/env node
/* Finds tests that can pass without checking anything. Reads the test files with the project's own TypeScript; runs nothing.
 *   node audit.mjs [dir-or-file ...] [--diff <git ref>] [--json] [--root <project>]
 * --diff looks only at test files changed since the branch left <git ref>. */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { changedSince, fail, parseArgs, projectTypeScript } from './shared.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['json'], values: ['root', 'diff'] })
const root = resolve(args.root ?? '.')
const ts = projectTypeScript(root, args._.map((path) => resolve(root, path)))

const RULES = {
  'no-assertion': 'nothing in the test can fail it, except a thrown error',
  'may-return-early': 'a bare return comes before the first assertion, so the test passes without checking',
  'conditional-only': 'every assertion is behind an if, so none may run',
  'catch-only': 'the only assertions are in a catch: when nothing is thrown, the test passes',
  'swallowed': 'the assertions are in a try whose catch takes any error, a failed assertion too',
  'not-awaited': 'the assertion is a promise nobody awaits or returns: the test is over before it can fail. (vitest waits for expect(...).resolves and .rejects by itself, with a warning; jest and Playwright do not)',
  'detached': 'an assertion in a callback nobody waits for: of a promise, a timer, or forEach with an async function. The test passes whatever it says; vitest reports it beside the tests if it fails before the run ends, jest not at all',
  'no-matcher': 'expect(...) with no matcher called on it checks nothing',
  'compares-itself': 'both sides are the same thing, or both are constants: it can never fail',
  'checks-itself': 'reaches nothing outside its own file: what it checks was written in the test, or is its own mock',
  'not-run': 'skipped, or keeps the others from running',
  'awaited-by-luck': 'expect(...).resolves or .rejects without an await: vitest 3 and 4 wait for it with a warning, the next one fails the test',
  'loop-only': 'every assertion is in a loop over a list that may be empty: say how many there should be',
  'weak-only': 'only checks that something exists or does not throw',
  'fixed-sleep': 'waits for time instead of for the thing itself: slow when it is quick, wrong when it is slow',
  'reads-source': 'asserts on source text instead of behaviour',
}
const WEAK = new Set(['toBeDefined', 'toBeTruthy', 'not.toThrow', 'not.toBeNull', 'not.toBeUndefined'])
/** What tests are written with. Anything else a test file imports is, or leads to, the thing under test. */
const TEST_LIB = /^(?:vitest|@vitest\/|jest|@jest\/|node:test|bun:test|(?:node:)?assert(?:\/strict)?|chai|sinon|uvu|tap|ava|expect|fast-check|testdouble|power-assert)(?:$|\/)/u
/** Names that are always there and lead nowhere: the language's own, and what the runner gives every test. */
const HOME = new Set('undefined NaN Infinity Math JSON Object Array String Number Boolean BigInt Symbol Date Promise Map Set WeakMap WeakSet RegExp Error TypeError RangeError SyntaxError AggregateError console parseInt parseFloat isNaN isFinite structuredClone setTimeout clearTimeout setInterval clearInterval setImmediate queueMicrotask Uint8Array Uint16Array Uint32Array Int32Array Float64Array ArrayBuffer DataView TextEncoder TextDecoder URL URLSearchParams Intl Buffer Reflect Proxy encodeURIComponent decodeURIComponent arguments expect describe it test vi jest beforeEach afterEach beforeAll afterAll before after assert suite specify'.split(' '))
/** Worth a look rather than wrong: listed after the rest. */
const LOOK = new Set(['awaited-by-luck', 'loop-only', 'weak-only', 'fixed-sleep', 'reads-source'])
/** Whether tests without an import of their own runner are vitest's. */
const runsVitest = (() => { try { const { dependencies, devDependencies, scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')); return 'vitest' in { ...dependencies, ...devDependencies } || /\bvitest\b|\bvp test\b/u.test(JSON.stringify(scripts ?? {})) } catch { return false } })()
/** What vitest, jest, Playwright and node:test each take for a test file. */
const TEST_FILE = /(?:\.(?:test|spec)\.[cm]?[jt]sx?$)|(?:[\\/]__tests__[\\/].*\.[cm]?[jt]sx?$)|(?:[\\/]tests?[\\/].*\.[cm]?[jt]s$)|(?:[\\/](?:test|test-[^\\/]+|[^\\/]+[-_]test)\.[cm]?[jt]s$)/u
/** Playwright's own checks wait for the page, so each is a promise. */
const WAITS = /^to(?:Be(?:Attached|Checked|Disabled|Editable|Empty|Enabled|Focused|Hidden|InViewport|Visible|OK)|Contain(?:Text|Class)|Have(?:Accessible\w+|Attribute|Class|Count|CSS|Id|JSProperty|Role|Screenshot|Text|Title|URL|Values?)|MatchAriaSnapshot)$/u
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', '.git', '.next', '.turbo', '.claude', 'vendor'])

function* testFiles(path) {
  const info = statSync(path, { throwIfNoEntry: false })
  if (info === undefined) return
  if (info.isFile()) return void (yield path)
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (entry.isDirectory() ? SKIP_DIRS.has(entry.name) : !TEST_FILE.test(join(path, entry.name))) continue
    yield* testFiles(join(path, entry.name))
  }
}

const isFn = (node) => node !== undefined && (ts.isArrowFunction(node) || ts.isFunctionExpression(node))
const nameOf = (expr) => (ts.isIdentifier(expr) ? expr.text : ts.isPropertyAccessExpression(expr) ? expr.name.text : '')

/** `it`, `test`, `it.each(...)`, `it.skipIf(x)`, `test.concurrent`: the words of the callee, first to last. */
function calleeWords(expr) {
  if (ts.isCallExpression(expr) || ts.isTaggedTemplateExpression(expr)) return calleeWords(expr.expression ?? expr.tag)
  if (ts.isPropertyAccessExpression(expr)) return [...calleeWords(expr.expression), expr.name.text]
  return ts.isIdentifier(expr) ? [expr.text] : []
}

function lookAt(file) {
  const text = readFileSync(file, 'utf8')
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, /x$/u.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const at = (node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
  const found = []
  let tests = 0

  // Helpers that assert for the test: named so, or holding an assertion in this file.
  const asserting = new Set()
  const helpers = new Map()
  const constants = new Map()
  const collect = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name) helpers.set(node.name.text, node)
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined) (isFn(node.initializer) ? helpers : constants).set(node.name.text, node.initializer)
    ts.forEachChild(node, collect)
  }
  collect(source)
  const vitest = /['"]vitest['"]/u.test(text) || (runsVitest && !/['"](?:@jest\/globals|node:test|bun:test)['"]/u.test(text))
  const playwright = /['"]@playwright\/test['"]/u.test(text)

  /* Does a test reach anything that is not written in this file? Followed by name: what the test names, what those lean on,
   * and what every hook sets up. A name nobody declared here (fetch, process, document) leads out as well. */
  const outside = new Set(), declared = new Set(), leans = new Map(), hooks = []
  const lean = (name, node) => { if (node !== undefined) leans.set(name, [...(leans.get(name) ?? []), node]) }
  const bound = (name, into = []) => { if (ts.isIdentifier(name)) into.push(name.text); else for (const one of name.elements ?? []) if (!ts.isOmittedExpression(one)) bound(one.name, into); return into }
  const survey = (node) => {
    if (ts.isImportDeclaration(node) && node.importClause !== undefined) {
      const names = [node.importClause.name?.text, ...(node.importClause.namedBindings === undefined ? [] : ts.isNamespaceImport(node.importClause.namedBindings) ? [node.importClause.namedBindings.name.text] : node.importClause.namedBindings.elements.map((one) => one.name.text))].filter(Boolean)
      for (const name of names) (TEST_LIB.test(node.moduleSpecifier.text) ? declared : outside).add(name)
      return
    }
    if (ts.isVariableDeclaration(node)) for (const name of bound(node.name)) { declared.add(name); lean(name, node.initializer ?? (node.parent.parent && ts.isForOfStatement(node.parent.parent) ? node.parent.parent.expression : undefined)) }
    else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isEnumDeclaration(node) || ts.isFunctionExpression(node) || ts.isClassExpression(node)) && node.name) { declared.add(node.name.text); lean(node.name.text, node) }
    else if (ts.isParameter(node)) for (const name of bound(node.name)) declared.add(name)
    else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(node.left)) lean(node.left.text, node.right)
    else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && /^(?:before|after)(?:Each|All)$|^before$|^after$/u.test(node.expression.text)) hooks.push(node)
    ts.forEachChild(node, survey)
  }
  survey(source)
  const named = (node, into) => {
    if (ts.isTypeNode(node)) return
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) into.add('import()')
    if (ts.isIdentifier(node)) {
      const up = node.parent
      const label = (ts.isPropertyAccessExpression(up) && up.name === node) || (ts.isBindingElement(up) && up.propertyName === node) || ((ts.isPropertyAssignment(up) || ts.isMethodDeclaration(up) || ts.isPropertyDeclaration(up) || ts.isJsxAttribute(up) || ts.isPropertySignature(up)) && up.name === node)
      if (!label) into.add(node.text)
      return
    }
    ts.forEachChild(node, (child) => named(child, into))
  }
  /** True when the test, with all it leans on in this file, never leaves the file. */
  const staysHome = (body) => {
    // What a describe.each hands down came from its table.
    for (let up = body.parent; up; up = up.parent) if (ts.isFunctionLike(up) && up.parameters.length > 0) return false
    const names = new Set(), seen = new Set()
    named(body, names)
    for (const hook of hooks) named(hook, names)
    for (const name of names) {
      if (outside.has(name) || (!declared.has(name) && !HOME.has(name))) return false
      if (seen.has(name)) continue
      seen.add(name)
      for (const node of leans.get(name) ?? []) named(node, names)
    }
    return true
  }
  // `import { strictEqual } from 'node:assert'` and `const { equal } = require('assert')`
  for (const [, inside] of text.matchAll(/(?:import|const|let|var)\s*(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*(?:from|=\s*require\()\s*['"](?:node:)?(?:assert(?:\/strict)?|chai|tap|uvu\/assert|power-assert|testdouble|sinon)['"]/gu)) for (const one of inside.split(',')) { const name = one.trim().split(/\s+as\s+|\s*:\s*/u).at(-1); if (name) asserting.add(name) }
  for (const [, name] of text.matchAll(/(?:import|const|let|var)\s+(?:\*\s+as\s+)?([\w$]+)\s*(?:,\s*\{[^}]*\}\s*)?(?:from|=\s*require\()\s*['"](?:node:)?assert(?:\/strict)?['"]/gu)) asserting.add(name).add(`${name}.`)

  const isAssertion = (node) => {
    if (!ts.isCallExpression(node)) return false
    const words = calleeWords(node.expression)
    if (['expect', 'assert', 'expectTypeOf', 'assertType', 'should'].includes(words[0])) return true
    // t.is(...), t.assert.equal(...), cy.get().should(...), screen.getBy*/findBy* throw when there is nothing there.
    if (words[0] === 't' && words.length > 1) return true
    // sinon.assert.calledOnce(...), fc.assert(...), and supertest's request.get('/').expect(200)
    if (words.includes('assert') || words.at(-1) === 'expect' || asserting.has(`${words[0]}.`)) return true
    const last = words.at(-1) ?? ''
    if (/^(?:should|toHave|toBe|toEqual|toMatch|toThrow)/u.test(last)) return true
    if (/^(?:until|eventually|poll)/u.test(last)) return true
    if (/^(?:get|find)(?:All)?By/u.test(last) || last === 'waitFor' || /^waitFor[A-Z]/u.test(last)) return last !== 'waitForTimeout'
    return /^(?:expect|assert|check|verify|ensure|must)[A-Z_]/u.test(last) || asserting.has(words.length === 1 ? words[0] : '')
  }
  for (let grew = true; grew; ) {
    grew = false
    for (const [name, fn] of helpers) {
      if (asserting.has(name)) continue
      let has = false
      const walk = (node) => void (has ||= isAssertion(node), has || ts.forEachChild(node, walk))
      ts.forEachChild(fn, walk)
      if (has) (asserting.add(name), (grew = true))
    }
  }

  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const words = calleeWords(node.expression)
      const body = node.arguments.findLast?.(isFn) ?? [...node.arguments].reverse().find(isFn)
      const title = node.arguments[0]
      if (['it', 'test', 'specify'].includes(words[0]) && body !== undefined && title !== undefined && !isFn(title)) {
        tests += 1
        judge(node, words, body, title.getText(source).slice(0, 110))
        return
      }
      if (['it', 'test', 'describe'].includes(words[0]) && words.some((w) => w === 'only' || w === 'skip' || w === 'todo')) {
        found.push({ rule: 'not-run', line: at(node), title: `${words.join('.')} ${title?.getText(source).slice(0, 90) ?? ''}` })
      }
    }
    ts.forEachChild(node, visit)
  }

  function judge(call, words, body, title) {
    const add = (rule, node = call) => found.push({ rule, line: at(node), title })
    if (words.includes('only') || words.includes('skip')) add('not-run')
    const assertions = []
    const returns = []
    /** What stands between the test's own body and a node: a branch or loop may not run, a callback may not be called. */
    const walk = (node, around) => {
      if (ts.isThrowStatement(node) && !around.includes('fn')) assertions.push({ node, around: around.filter((kind) => kind !== 'if' && kind !== 'catch'), name: 'throw' })
      if (isAssertion(node)) assertions.push({ node, around, name: assertionName(node) })
      if (ts.isReturnStatement(node) && node.expression === undefined && !around.includes('fn')) returns.push(node)
      if (ts.isCallExpression(node)) sleepOrSource(node, add)
      if (ts.isIfStatement(node)) {
        walk(node.expression, around)
        walk(node.thenStatement, alwaysThere(node.expression) ? around : [...around, 'if'])
        // Both sides assert: one of them runs.
        if (node.elseStatement) walk(node.elseStatement, [...around, 'if'])
        return
      }
      if (ts.isConditionalExpression(node)) return ts.forEachChild(node, (child) => walk(child, child === node.condition ? around : [...around, 'if']))
      if (ts.isCatchClause(node)) return ts.forEachChild(node, (child) => walk(child, [...around, 'catch']))
      if (ts.isForOfStatement(node) || ts.isForInStatement(node) || ts.isWhileStatement(node)) {
        // A loop over a literal list always runs.
        const sure = ts.isForOfStatement(node) && neverEmpty(node.expression)
        return ts.forEachChild(node, (child) => walk(child, child === node.statement && !sure ? [...around, 'loop'] : around))
      }
      if (isFn(node) || ts.isFunctionDeclaration(node)) return ts.forEachChild(node, (child) => walk(child, [...around, 'fn']))
      ts.forEachChild(node, (child) => walk(child, around))
    }
    ts.forEachChild(body, (child) => walk(child, []))

    for (const { node, around } of assertions) empty(node, around, body, add)
    const counted = /\bexpect\s*\.\s*(?:assertions|hasAssertions)\s*\(/u.test(body.getText(source))
    if (words.includes('skip') || words.includes('todo')) return
    // `it(name, () => check.run())` hands the whole test to somebody else, who may well assert.
    if (assertions.length === 0) return ts.isCallExpression(body.body) ? undefined : add('no-assertion')
    if (counted) return
    const first = Math.min(...assertions.map(({ node }) => node.getStart(source)))
    const early = returns.find((node) => node.getStart(source) < first)
    if (early !== undefined) add('may-return-early', early)
    if (!call.arguments.some((arg) => isFn(arg) && arg.parameters.some(({ name }) => name.getText(source) === 'done')) && assertions.some(({ node }) => direct(node) && loose(node, body))) add('detached')
    if (assertions.some(({ around }) => !around.includes('catch')) && assertions.every(({ node, around }) => around.includes('catch') || swallowed(node, body))) add('swallowed')
    const behind = (...kinds) => ({ around }) => kinds.some((kind) => around.includes(kind))
    if (assertions.every(behind('catch'))) add('catch-only')
    else if (assertions.every(behind('if', 'catch')) && !bothSides(body, assertions)) add('conditional-only')
    else if (assertions.every(behind('if', 'catch', 'loop')) && !bothSides(body, assertions)) add('loop-only')
    if (assertions.every(({ name }) => WEAK.has(name))) add('weak-only')
    // A test that is handed something (a page, a case from a table) has it from outside.
    if (!call.arguments.some((arg) => isFn(arg) && arg.parameters.length > 0) && !words.includes('each') && !/\b(?:expectTypeOf|assertType)\b/u.test(body.getText(source)) && staysHome(body)) add('checks-itself')
  }

  /** The whole chain an `expect(...)` starts: `expect(a).not.toBe(b)`. */
  function chain(node) {
    let top = node
    while (top.parent && (ts.isPropertyAccessExpression(top.parent) || ts.isCallExpression(top.parent)) && top.parent.expression === top) top = top.parent
    return top
  }

  /** Assertions that are there and check nothing. */
  function empty(node, around, body, add) {
    if (!ts.isCallExpression(node) || calleeWords(node.expression).join('.') !== 'expect') return
    const top = chain(node)
    const alone = ts.isExpressionStatement(top.parent)
    // chai's `expect(x).to.be.true` ends without a call and does check, so only names like toBe count.
    if (alone && (top === node || (ts.isPropertyAccessExpression(top) && /^to[A-Z]/u.test(top.name.text)))) return add('no-matcher', node)
    if (alone && /\)\s*\.\s*(?:resolves|rejects)\b/u.test(top.getText(source).slice(node.getText(source).length - 1))) return add(vitest ? 'awaited-by-luck' : 'not-awaited', node)
    if (alone && playwright && ts.isCallExpression(top) && WAITS.test(nameOf(top.expression))) return add('not-awaited', node)
    if (!ts.isCallExpression(top) || !/^to(?:Be|Equal|StrictEqual)$/u.test(nameOf(top.expression))) return
    const [left, right] = [node.arguments[0], top.arguments[0]]
    if (left === undefined || right === undefined || ts.isPropertyAccessExpression(top.expression) && nameOf(top.expression.expression) === 'not') return
    const plain = (n) => ts.isIdentifier(n) || n.kind === ts.SyntaxKind.ThisKeyword || (ts.isPropertyAccessExpression(n) && plain(n.expression))
    const literal = (n) => ts.isLiteralExpression(n) || [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword].includes(n.kind)
    // `expect(true).toBe(true)` at the end of a branch says "got here", which can matter; as the first thing it says nothing.
    if ((plain(left) && left.getText(source) === right.getText(source)) || (literal(left) && literal(right) && !around.some((kind) => kind !== 'fn'))) add('compares-itself', node)
  }

  /** In a try whose catch lets every error pass: it neither throws nor looks at more than that there was one. */
  function swallowed(node, body) {
    for (let n = node; n !== body && n.parent; n = n.parent) {
      if (isFn(n)) return false
      const attempt = n.parent
      if (!ts.isTryStatement(attempt) || attempt.tryBlock !== n || attempt.catchClause === undefined) continue
      let strict = false
      const walk = (inner) => {
        if (ts.isThrowStatement(inner) || (ts.isCallExpression(inner) && /^(?:fail|done|reject)$/u.test(calleeWords(inner.expression).at(-1) ?? ''))) strict = true
        if (isAssertion(inner) && !WEAK.has(assertionName(inner)) && !/toBeInstanceOf\(\s*Error\s*\)/u.test(chain(inner).getText(source))) strict = true
        ts.forEachChild(inner, walk)
      }
      walk(attempt.catchClause.block)
      if (!strict) return true
    }
    return false
  }

  /** An `expect` or `assert` written here, and not a helper that may hold one. */
  const direct = (node) => ts.isCallExpression(node) && ['expect', 'assert'].includes(calleeWords(node.expression)[0])

  /** Inside a callback given to `.then()` or a timer that is neither awaited, returned nor kept. */
  function loose(node, body) {
    for (let n = node; n !== body && n.parent; n = n.parent) {
      if (!isFn(n) || !ts.isCallExpression(n.parent)) continue
      const word = nameOf(n.parent.expression)
      const over = /^(?:forEach|map)$/u.test(word) && n.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.AsyncKeyword)
      if (!over && !/^(?:then|catch|finally|setTimeout|setImmediate|nextTick|queueMicrotask)$/u.test(word)) continue
      let top = chain(n.parent)
      while (ts.isParenthesizedExpression(top.parent)) top = top.parent
      if (ts.isExpressionStatement(top.parent) || ts.isVoidExpression?.(top.parent)) return true
    }
    return false
  }

  /** if/else where each side holds an assertion of its own. */
  function bothSides(body, assertions) {
    let yes = false
    const walk = (node) => {
      if (ts.isIfStatement(node) && node.elseStatement) {
        const holds = (side) => assertions.some(({ node: a }) => a.pos >= side.pos && a.end <= side.end)
        yes ||= holds(node.thenStatement) && holds(node.elseStatement)
      }
      ts.forEachChild(node, walk)
    }
    walk(body)
    return yes
  }

  function assertionName(node) {
    let top = node
    while (top.parent && (ts.isPropertyAccessExpression(top.parent) || ts.isCallExpression(top.parent)) && (top.parent.expression === top)) top = top.parent
    const end = ts.isCallExpression(top) ? top.expression : top
    return ts.isPropertyAccessExpression(end) && nameOf(end.expression) === 'not' ? `not.${end.name.text}` : nameOf(end)
  }

  /** `if (list)` where the list was written out a few lines above: that branch always runs. */
  function alwaysThere(expr) {
    if (ts.isParenthesizedExpression(expr)) return alwaysThere(expr.expression)
    if (expr.kind === ts.SyntaxKind.TrueKeyword) return true
    const value = ts.isIdentifier(expr) ? constants.get(expr.text) : undefined
    return value !== undefined && (ts.isArrayLiteralExpression(value) || ts.isObjectLiteralExpression(value) || ts.isNewExpression(value))
  }

  /** A list written out with something in it, here or as a constant of this file. */
  function neverEmpty(expr, depth = 0) {
    if (depth > 4) return false
    if (ts.isAsExpression(expr) || ts.isSatisfiesExpression?.(expr) || ts.isParenthesizedExpression(expr)) return neverEmpty(expr.expression, depth + 1)
    if (ts.isArrayLiteralExpression(expr)) return expr.elements.length > 0
    if (ts.isObjectLiteralExpression(expr)) return expr.properties.length > 0
    if (ts.isIdentifier(expr)) return constants.has(expr.text) && neverEmpty(constants.get(expr.text), depth + 1)
    if (ts.isCallExpression(expr)) {
      const words = calleeWords(expr.expression)
      if (words[0] === 'Object' && expr.arguments[0] !== undefined) return neverEmpty(expr.arguments[0], depth + 1)
      if (words.at(-1) === 'map' && ts.isPropertyAccessExpression(expr.expression)) return neverEmpty(expr.expression.expression, depth + 1)
    }
    return false
  }

  function sleepOrSource(node, add) {
    const last = calleeWords(node.expression).at(-1) ?? ''
    const number = (arg) => (arg !== undefined && ts.isNumericLiteral(arg) ? Number(arg.text.replaceAll('_', '')) : null)
    const ms = last === 'setTimeout' ? sleepsFor(node, number) : /^(?:sleep|delay|wait|waitForTimeout|pause)$/u.test(last) ? number(node.arguments[0]) : null
    if (ms !== null && ms >= 20) add('fixed-sleep', node)
    if (/^readFile(?:Sync)?$/u.test(last) && /\.(?:[cm]?tsx?|jsx)['"`]/u.test(node.getText(source))) add('reads-source', node)
  }
  /** `new Promise((done) => setTimeout(done, 500))`, and not a timer the test sets up for something else. */
  function sleepsFor(node, number) {
    const inPromise = (n, depth = 0) => n !== undefined && depth < 5 && ((ts.isNewExpression(n) && nameOf(n.expression) === 'Promise') || inPromise(n.parent, depth + 1))
    return node.arguments[0] !== undefined && ts.isIdentifier(node.arguments[0]) && inPromise(node.parent) ? number(node.arguments[1]) : null
  }

  visit(source)
  return { file: relative(root, file), tests, found }
}

const changed = changedSince(root, args.diff)
const files = [...new Set((args._.length > 0 ? args._ : ['.']).flatMap((path) => [...testFiles(resolve(root, path))]))].filter((file) => changed === null || changed.has(relative(root, file)))
const looked = files.map(lookAt)
const total = looked.reduce((sum, { tests }) => sum + tests, 0)
for (const path of args._) if (statSync(resolve(root, path), { throwIfNoEntry: false }) === undefined) fail(`no such file or folder: ${path}`)
if (total === 0 && changed !== null) { console.log(`No test files changed since ${args.diff}.`); process.exit(0) }
if (total === 0) fail(`No tests read (${files.length} file${files.length === 1 ? '' : 's'} looked like tests). That says nothing about them: name the folder or the files they are in.`)
const all = looked.flatMap(({ file, found }) => found.map((entry) => ({ file, ...entry })))
if (args.json) console.log(JSON.stringify({ files: files.length, tests: total, found: all }, null, 1))
else {
  console.log(`${files.length} test files, ${total} tests\n`)
  for (const [rule, why] of Object.entries(RULES)) {
    const hits = all.filter((entry) => entry.rule === rule)
    if (hits.length === 0) continue
    console.log(`## ${rule}: ${hits.length}${LOOK.has(rule) ? ' (worth a look)' : ''}\n${why}`)
    for (const { file, line, title } of hits.slice(0, 40)) console.log(`- ${file}:${line} ${title}`)
    if (hits.length > 40) console.log(`- and ${hits.length - 40} more (--json lists all)`)
    console.log('')
  }
  if (all.length === 0) console.log('Nothing found. That says the tests can fail, not that they do: prove.mjs tells.')
}
