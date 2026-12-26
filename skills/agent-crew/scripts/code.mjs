/* The code files of a project, read once, and where each import leads. Used by the three tools; nothing to run here. */
import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'

const SKIP = new Set(['node_modules', 'coverage', '__snapshots__', '__generated__'])
/** Beside a package.json these are made or only served; deeper down they are names like any other (`src/public`). */
const BESIDE = new Set(['dist', 'build', 'out', 'vendor', 'public', 'generated'])
const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/u
const OTHER = /\.(?:py|go|rs|rb|php|java|kt|cs|swift|scala|ex|dart|c|cc|cpp)$/u
export const TEST = /\.(?:test|spec|stories|e2e)\.|(?:^|\/)(?:__tests__|__mocks__|tests?|e2e|__e2e__)\//u
/** How a tool is set up is no part of the product: every package leans on the one at the root. */
const SETUP = /^(?:[\w.-]+\.(?:config|setup|workspace)|(?:vitest|vite|jest|eslint|playwright|tailwind|tsup|rollup|webpack|babel)(?:\.[\w-]+)*)\.[cm]?[jt]s$|^\.?eslintrc/u
const MADE = /\.(?:gen|generated|min)\.|\.d\.[cm]?ts$/u

export function readCode(root, { tests = false } = {}) {
  const ignored = ignoredIn(root)
  const files = new Map(), packages = new Map(), aliases = [], unread = new Map()
  const walk = (dir) => {
    const entries = readdirSync(join(root, dir), { withFileTypes: true })
    const atRoot = dir === '.' || entries.some(({ name }) => name === 'package.json')
    for (const entry of entries) {
      const path = join(dir, entry.name).replaceAll('\\', '/')
      if (ignored.has(path)) continue
      if (entry.isSymbolicLink() && statSync(join(root, path), { throwIfNoEntry: false })?.isFile() !== true) continue
      if (entry.isDirectory()) { if (!SKIP.has(entry.name) && !entry.name.startsWith('.') && !(atRoot && BESIDE.has(entry.name))) walk(path); continue }
      if (OTHER.test(entry.name)) unread.set(entry.name.split('.').at(-1), (unread.get(entry.name.split('.').at(-1)) ?? 0) + 1)
      if (entry.name === 'package.json') { try { const p = JSON.parse(readFileSync(join(root, path), 'utf8')); if (p.name) packages.set(p.name, { dir, exports: p.exports, main: p.main }) } catch { /* unreadable: nothing leads there */ } }
      if (/^tsconfig.*\.json$/u.test(entry.name)) aliases.push(...pathsOf(root, dir, path))
      if (!CODE.test(entry.name) || MADE.test(entry.name) || (atRoot && SETUP.test(entry.name)) || (!tests && TEST.test(path))) continue
      const whole = readFileSync(join(root, path), 'utf8')
      const text = /\.(?:vue|svelte|astro)$/u.test(path) ? scriptOf(whole) : whole
      // A file made by a tool says so at its top.
      if (text.length < 1_000_000 && !/@generated|auto-?generated|do not edit/iu.test(text.slice(0, 400))) files.set(path, text)
    }
  }
  walk('.')
  aliases.sort((a, b) => b.dir.length - a.dir.length || b.from.length - a.from.length)
  return { files, packages, aliases, unread }
}

/** The script of a component file, on the lines it stands on. */
function scriptOf(text) {
  let out = ''
  for (const match of text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>|^---\r?\n([\s\S]*?)\r?\n---/gu)) {
    const code = match[1] ?? match[2], from = match.index + match[0].indexOf(code)
    out += '\n'.repeat(Math.max(0, text.slice(0, from).split('\n').length - out.split('\n').length)) + code
  }
  return out
}
export const notRead = ({ unread }) => (unread.size === 0 ? '' : ` Not read: ${[...unread].map(([end, count]) => `${count} .${end}`).join(', ')} files.`)

/** What git is told to leave alone is made by something, wherever it lies. */
function ignoredIn(root) {
  const asked = spawnSync('git', ['-C', root, 'ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'], { encoding: 'utf8', maxBuffer: 1 << 28 })
  return new Set((asked.status === 0 ? asked.stdout : '').split('\0').filter(Boolean).map((path) => path.replace(/\/$/u, '')))
}

function pathsOf(root, dir, path) {
  try {
    const text = readFileSync(join(root, path), 'utf8').replaceAll(/("(?:[^"\\]|\\.)*")|\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu, '$1').replaceAll(/,(\s*[}\]])/gu, '$1')
    const { baseUrl = '.', paths = {} } = JSON.parse(text).compilerOptions ?? {}
    return Object.entries(paths).flatMap(([from, to]) => to.map((one) => ({ dir, from: from.replace(/\*$/u, ''), star: from.endsWith('*'), to: normalize(join(dir, baseUrl, one.replace(/\*$/u, ''))) })))
  } catch { return [] }
}

const ENDS = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.cts', '/index.ts', '/index.tsx', '/index.js', '/index.mjs', '.vue', '.svelte']
const firstFile = (value) => (typeof value === 'string' ? value : value && typeof value === 'object' ? firstFile(value.source ?? value.development ?? value.types ?? value.import ?? value.default ?? Object.values(value)[0]) : undefined)

/** file -> [{ to, line, types, names }], only imports that lead to a file of the project. */
export function graphOf(ts, { files, packages, aliases }) {
  const known = (path) => {
    const at = normalize(path).replaceAll('\\', '/')
    for (const end of ENDS) if (files.has(at + end)) return at + end
    const bare = at.replace(/\.[cm]?jsx?$/u, '')
    if (bare !== at) for (const end of ENDS.slice(1)) if (files.has(bare + end)) return bare + end
    return null
  }
  const lead = (from, spec) => {
    if (spec.startsWith('.')) return known(join(dirname(from), spec))
    for (const { dir, from: head, star, to } of aliases) {
      if (dir !== '.' && !from.startsWith(`${dir}/`)) continue
      if (star ? spec.startsWith(head) : spec === head) { const hit = known(join(to, star ? spec.slice(head.length) : '')); if (hit !== null) return hit }
    }
    const name = spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/')
    const pack = packages.get(name)
    if (pack === undefined) return null
    const rest = spec.slice(name.length + 1), key = rest === '' ? '.' : `./${rest}`
    let target = firstFile(typeof pack.exports === 'string' && rest === '' ? pack.exports : pack.exports?.[key])
    if (target === undefined && pack.exports && typeof pack.exports === 'object') for (const [pattern, value] of Object.entries(pack.exports)) {
      const [head, tail] = pattern.split('*')
      if (tail !== undefined && key.startsWith(head) && key.endsWith(tail)) target = firstFile(value)?.replace('*', key.slice(head.length, key.length - tail.length))
    }
    // What is published points at built files; the source lies where it was built from.
    for (const one of [target, target?.replace(/(^|\/)(?:dist|build|lib)\//u, '$1src/'), rest === '' ? pack.main : undefined, rest === '' ? 'src/index' : `src/${rest}`, rest === '' ? 'index' : rest]) {
      const hit = one === undefined ? null : known(join(pack.dir, one))
      if (hit !== null) return hit
    }
    return null
  }
  const graph = new Map()
  for (const [file, text] of files) {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, /x$/u.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const out = []
    const add = (node, spec, types, names) => { const to = lead(file, spec); if (to !== null && to !== file) out.push({ to, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, types, names }) }
    const visit = (node) => {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined) {
        const clause = node.importClause, named = clause?.namedBindings ?? node.exportClause
        const list = named !== undefined && (ts.isNamedImports(named) || ts.isNamedExports(named)) ? [...named.elements] : []
        const types = Boolean(node.isTypeOnly || clause?.isTypeOnly || (list.length > 0 && clause?.name === undefined && list.every((one) => one.isTypeOnly)))
        add(node, node.moduleSpecifier.text, types, [...(clause?.name ? ['default'] : []), ...(list.length > 0 ? list.map((one) => (one.propertyName ?? one.name).text) : named !== undefined ? ['*'] : [])])
      } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require')) && node.arguments[0] !== undefined && ts.isStringLiteralLike(node.arguments[0])) add(node, node.arguments[0].text, node.expression.kind === ts.SyntaxKind.ImportKeyword ? 'later' : false, ['*'])
      ts.forEachChild(node, visit)
    }
    visit(source)
    graph.set(file, out)
  }
  return graph
}

/** The part of the project a file belongs to: its package, or its first folders when there is one package only. */
export function partsOf({ files, packages }, depth) {
  const dirs = [...packages.values()].map(({ dir }) => dir).filter((dir) => dir !== '.').sort((a, b) => b.length - a.length)
  const byPackage = depth === undefined && dirs.length > 1
  const names = new Map([...packages].map(([name, { dir }]) => [dir, name]))
  // Without packages: the folders under the one that holds nearly everything.
  let head = ''
  if (!byPackage && depth === undefined) for (;;) {
    const next = new Map()
    for (const file of files.keys()) if (file.startsWith(head)) { const rest = file.slice(head.length), cut = rest.indexOf('/'); const name = cut < 0 ? '' : rest.slice(0, cut + 1); next.set(name, (next.get(name) ?? 0) + 1) }
    const [name, count] = [...next].sort((a, b) => b[1] - a[1])[0] ?? ['', 0]
    if (name === '' || count < [...next.values()].reduce((sum, one) => sum + one, 0) * 0.8) break
    head += name
  }
  return (file) => {
    if (byPackage) { const dir = dirs.find((one) => file.startsWith(`${one}/`)); return dir === undefined ? '(root)' : names.get(dir) }
    if (depth !== undefined) return file.split('/').slice(0, -1).slice(0, depth).join('/') || '(root)'
    if (!file.startsWith(head)) return file.split('/')[0]
    const rest = file.slice(head.length)
    return rest.includes('/') ? head + rest.slice(0, rest.indexOf('/')) : `${head}(files)`
  }
}

export const lineCount = (text) => text.split('\n').length
