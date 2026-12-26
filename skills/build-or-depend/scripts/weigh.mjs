#!/usr/bin/env node
/* What a dependency really costs and gives here: how much of it is used, by how many files, and what comes along with it.
 *   node weigh.mjs                      every dependency, the ones easiest to be rid of first, and two that do one job
 *   node weigh.mjs lodash dayjs         these, with the places they are used
 *     [--root <project>] [--dev] [--online] [--json]
 * --online asks registry.npmjs.org about age and upkeep, and so sends it the names. Left out: packages marked private, those
 * whose scope has a registry of its own in an .npmrc, and those the lock file has from elsewhere. For any other name nobody
 * may see, leave --online away. Changes nothing. */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { findTypeScript, parseArgs } from './shared.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['dev', 'online', 'json'], values: ['root', 'top'] })
const root = resolve(args.root ?? '.')
const ts = findTypeScript(root)
const SKIP = new Set(['node_modules', 'dist', 'build', 'coverage', '.git', '.next', '.turbo', '.claude', 'vendor', 'out'])
const readJson = (path) => { try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return null } }

/** Every package.json of the project itself: one, or a workspace's. */
const manifests = [], sources = [], others = []
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    // A link that leads nowhere, or back up into the project.
    if (entry.isSymbolicLink() && statSync(path, { throwIfNoEntry: false })?.isFile() !== true) continue
    if (entry.isDirectory()) { if (!SKIP.has(entry.name) && (!entry.name.startsWith('.') || entry.name === '.github' || entry.name === '.storybook')) walk(path) }
    else if (entry.name === 'package.json') { const json = readJson(path); if (json !== null) manifests.push({ dir, json }) }
    else if (/\.(?:[cm]?[jt]sx?|vue|svelte|astro|mdx|html|css|s[ac]ss|less)$/u.test(entry.name)) sources.push(path)
    else if (!/(?:lock|\.md$|^LICEN[CS]E|^CHANGELOG)/iu.test(entry.name) && (statSync(path, { throwIfNoEntry: false })?.size ?? Infinity) < 300_000) others.push(path)
  }
}
walk(root)
if (manifests.length === 0) { console.error(`no package.json in ${root}`); process.exit(2) }
const ours = new Set(manifests.map(({ json }) => json.name).filter(Boolean))
const declared = new Map()
for (const { dir, json } of manifests) for (const [field, list] of [['dependencies', json.dependencies], ['optionalDependencies', json.optionalDependencies], ...(args.dev ? [['devDependencies', json.devDependencies]] : [])]) {
  for (const [name, wanted] of Object.entries(list ?? {})) {
    if (ours.has(name) || /^(?:workspace|link|file|portal):/u.test(wanted)) continue
    const entry = declared.get(name) ?? { name, wanted, field, from: [] }
    entry.from.push(dir)
    declared.set(name, entry)
  }
}
const packageOf = (spec) => (/^(?:[./]|node:|#|@\/|~)/u.test(spec) ? null : spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/'))

/* ---- how it is used */
/** Without TypeScript to read with: the imports as they are usually written, and each name counted where it is said again. */
function plainly(known, code, file) {
  const bare = code.replaceAll(/\/\*[\s\S]*?\*\//gu, (all) => all.replaceAll(/[^\n]/gu, ' ')).replaceAll(/(^|[^:'"`])\/\/[^\n]*/gu, '$1')
  const found = [
    ...[...bare.matchAll(/\b(?:import|export)\s+(type\s+)?([\w$*{}\s,]*?)\s*(?:from\s*)?['"]([^'"]+)['"]/gu)].map((m) => ({ at: m.index, types: m[1] !== undefined, what: m[2], spec: m[3] })),
    ...[...bare.matchAll(/(?:\b(?:const|let|var)\s+([\w$]+|\{[^}]*\})\s*=\s*(?:await\s+)?)?\b(?:require|import)\(\s*['"]([^'"]+)['"]\s*\)/gu)].map((m) => ({ at: m.index, types: false, what: m[1]?.startsWith('{') ? m[1].replaceAll(':', ' as ') : m[1] ? `* as ${m[1]}` : '', spec: m[2] })),
  ]
  for (const { at, types, what, spec } of found) {
    const name = packageOf(spec)
    if (name === null || !known(name)) continue
    const entry = usage(name)
    ;(isTest(file) ? entry.testFiles : entry.files).add(file)
    if (!types) entry.typesOnly = false
    if (entry.places.length < 6) entry.places.push(`${file}:${bare.slice(0, at).split('\n').length}`)
    const inside = /\{([^}]*)\}/u.exec(what)?.[1] ?? ''
    const outside = what.replace(/\{[^}]*\}/u, '')
    const names = [...inside.split(',').map((one) => one.trim().replace(/^type\s+/u, '')).filter(Boolean).map((one) => one.split(/\s+as\s+/u)), ...outside.split(',').map((one) => one.trim()).filter(Boolean).map((one) => (one.startsWith('*') ? ['*', one.split(/\s+as\s+/u)[1]] : ['default', one]))]
    if (names.length === 0) entry.names.set(spec.slice(name.length + 1) || '(whole)', 0)
    for (const [real, as = real] of names) {
      // `export * from` passes everything on under no name.
      if (!/^[\w$]+$/u.test(as)) { entry.names.set(real, entry.names.get(real) ?? 0); continue }
      const said = [...bare.matchAll(new RegExp(`(?<![\\w$.])${as.replaceAll('$', '\\$')}(?![\\w$])(?:\\.([\\w$]+))?`, 'gu'))].slice(1)
      if (said.length === 0) entry.names.set(real, entry.names.get(real) ?? 0)
      for (const one of said) {
        const key = (real === '*' || real === 'default') && one[1] ? one[1] : real
        entry.names.set(key, (entry.names.get(key) ?? 0) + 1)
        entry.calls += 1
      }
    }
  }
}
/** The project's own packages, and the files that say their name. */
const sayOurs = new Map([...ours].map((name) => [name, new Set()]))
const use = new Map()
const usage = (name) => { if (!use.has(name)) use.set(name, { files: new Set(), testFiles: new Set(), names: new Map(), calls: 0, places: [], typesOnly: true, mentions: [] }); return use.get(name) }
const isTest = (file) => /(?:\.(?:test|spec|stories)\.|[\\/](?:tests?|__tests__|e2e)[\\/])/u.test(file)
for (const path of sources) {
  const text = readFileSync(path, 'utf8')
  if (text.length > 1_500_000) continue
  const file = relative(root, path)
  for (const [name, files] of sayOurs) if (text.includes(name)) files.add(file)
  if (/\.(?:css|s[ac]ss|less)$/u.test(path)) {
    for (const [, spec] of text.matchAll(/@(?:import|plugin|use|forward|reference|config)\s+(?:url\()?["']([^"']+)["']/gu)) { const name = packageOf(spec.replace(/^~/u, '')); if (name && declared.has(name)) (usage(name).files.add(file), (usage(name).typesOnly = false)) }
    continue
  }
  const named = [...declared.keys()].filter((name) => new RegExp(`['"\`]${name.replaceAll(/[.*+?^$()|[\]\\]/gu, '\\$&')}(?:/[^'"\`]*)?['"\`]`, 'u').test(text))
  if (named.length === 0) continue
  for (const name of named) usage(name).mentions.push(file)
  const code = path.endsWith('.mdx') ? (text.match(/^(?:import|export)\b[^\n]*$/gmu) ?? []).join('\n') : /\.(?:vue|svelte|astro|html)$/u.test(path) ? [...text.matchAll(/<script[^>]*>([\s\S]*?)<\/script>|^---\n([\s\S]*?)\n---/gu)].map((m) => m[1] ?? m[2]).join('\n') : text
  if (ts === null) { plainly(name => declared.has(name), code, file); continue }
  const source = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true, /x$/u.test(path) ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const local = new Map()
  const add = (spec, node, names, types) => {
    const name = packageOf(spec)
    if (name === null || !declared.has(name)) return
    const entry = usage(name)
    ;(isTest(file) ? entry.testFiles : entry.files).add(file)
    if (!types) entry.typesOnly = false
    if (entry.places.length < 6) entry.places.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`)
    const sub = spec.slice(name.length + 1)
    for (const [imported, as] of names.length > 0 ? names : [[sub || '(whole)', null]]) {
      const key = imported === '*' || imported === 'default' ? (sub || imported) : imported
      if (!entry.names.has(key)) entry.names.set(key, 0)
      if (as !== null) local.set(as, { entry, key })
    }
  }
  const visit = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const names = []
      const clause = node.importClause
      if (clause?.name) names.push(['default', clause.name.text])
      const bound = clause?.namedBindings ?? node.exportClause
      if (bound && ts.isNamespaceImport(bound)) names.push(['*', bound.name.text])
      else if (bound?.elements) for (const el of bound.elements) names.push([(el.propertyName ?? el.name).text, el.name.text])
      add(node.moduleSpecifier.text, node, names, clause?.isTypeOnly === true || node.isTypeOnly === true)
      return
    }
    if (ts.isCallExpression(node) && node.arguments.length > 0 && ts.isStringLiteralLike(node.arguments[0]) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || /^require(?:\.resolve)?$/u.test(node.expression.getText(source)))) {
      const holder = node.parent
      const names = holder && ts.isVariableDeclaration(holder) ? (ts.isIdentifier(holder.name) ? [['*', holder.name.text]] : ts.isObjectBindingPattern(holder.name) ? holder.name.elements.map((el) => [(el.propertyName ?? el.name).getText(source), el.name.getText(source)]) : []) : []
      add(node.arguments[0].text, node, names, false)
    }
    if (ts.isIdentifier(node) && local.has(node.text) && !(node.parent && (ts.isImportSpecifier(node.parent) || ts.isImportClause(node.parent) || ts.isNamespaceImport(node.parent)) || (node.parent && ts.isPropertyAccessExpression(node.parent) && node.parent.name === node))) {
      const { entry, key } = local.get(node.text)
      // `_.debounce(...)`: what is used is the member and not the whole.
      const member = (key === '*' || key === 'default') && node.parent && ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node ? node.parent.name.text : key
      entry.names.set(member, (entry.names.get(member) ?? 0) + 1)
      entry.calls += 1
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
}
/** Named in a script or a config rather than imported: a tool, a plugin, a types package. */
const elsewhereOf = (name) => {
  const out = manifests.flatMap(({ dir, json }) => Object.entries(json.scripts ?? {}).filter(([, line]) => new RegExp(`(?:^|[\\s/"'])${name.replaceAll(/[.*+?^$()|[\]\\]/gu, '\\$&')}(?:$|[\\s"'/@])`, 'u').test(line)).map(([key]) => `${relative(root, join(dir, 'package.json'))} script "${key}"`))
  for (const { dir } of manifests) for (const entry of readdirSync(dir)) if (/(?:^\.|config|rc)/u.test(entry) && /\.(?:json|[cm]?[jt]s|ya?ml)$/u.test(entry) && statSync(join(dir, entry), { throwIfNoEntry: false })?.isFile() && readFileSync(join(dir, entry), 'utf8').includes(name)) out.push(relative(root, join(dir, entry)))
  return [...new Set(out)]
}

const told = new Map()
const elsewhere = (name) => { if (!told.has(name)) told.set(name, elsewhereOf(name)); return told.get(name) }

/* ---- what comes with it */
const find = (name, from) => {
  for (let dir = from; ; dir = dirname(dir)) {
    const at = join(dir, 'node_modules', name)
    if (existsSync(join(at, 'package.json'))) return realpathSync(at)
    if (dirname(dir) === dir) return null
  }
}
const sizes = new Map()
const sizeOf = (dir) => {
  if (sizes.has(dir)) return sizes.get(dir)
  let bytes = 0
  const count = (at) => { for (const entry of readdirSync(at, { withFileTypes: true })) { if (entry.name === 'node_modules') continue; const path = join(at, entry.name); if (entry.isDirectory()) count(path); else if (entry.isFile()) bytes += statSync(path).size } }
  count(dir)
  sizes.set(dir, bytes)
  return bytes
}
const packages = new Map()
const about = (dir) => { if (!packages.has(dir)) packages.set(dir, readJson(join(dir, 'package.json')) ?? {}); return packages.get(dir) }
/** With `peers`, also what a package expects the project to have put there for it. */
const closure = (start, peers = false) => {
  const seen = new Set()
  const todo = [start]
  while (todo.length > 0) {
    const dir = todo.pop()
    if (dir === null || seen.has(dir)) continue
    seen.add(dir)
    for (const name of Object.keys({ ...about(dir).dependencies, ...about(dir).optionalDependencies, ...(peers ? about(dir).peerDependencies : {}) })) todo.push(find(name, dir))
  }
  return seen
}
const placed = [...declared.values()].map((entry) => ({ ...entry, dir: entry.from.map((dir) => find(entry.name, dir)).find((dir) => dir !== null) ?? null }))
const closures = new Map(placed.filter(({ dir }) => dir !== null).map(({ name, dir }) => [name, closure(dir)]))
/** Who expects each package to be there without bringing it: taking it out breaks them, and no import in the project shows it. */
const askers = new Map()
for (const [name, set] of closures) for (const dir of set) for (const peer of Object.keys(about(dir).peerDependencies ?? {})) {
  if (peer === name || !declared.has(peer) || about(dir).name === peer) continue
  const list = askers.get(peer) ?? new Map()
  if (!list.has(name)) list.set(name, { by: about(dir).name, through: name, optional: about(dir).peerDependenciesMeta?.[peer]?.optional === true })
  askers.set(peer, list)
}
const holders = new Map()
for (const [name] of closures) for (const dir of closure(placed.find((one) => one.name === name).dir, true)) holders.set(dir, [...(holders.get(dir) ?? []), name])

/** Packages this project does not get from the public registry: their names are nobody's business there. */
const npmrc = [join(root, '.npmrc'), join(homedir(), '.npmrc')].map((path) => { try { return readFileSync(path, 'utf8') } catch { return '' } }).join('\n')
const ownScopes = new Set([...npmrc.matchAll(/^\s*(@[^:\s]+):registry\s*=\s*(\S+)/gmu)].filter(([, , url]) => !/registry\.npmjs\.org/u.test(url)).map(([, scope]) => scope))
const ownRegistry = /^\s*registry\s*=\s*(?!.*registry\.(?:npmjs\.org|yarnpkg\.com))\S+/mu.test(npmrc)
const locked = ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml'].map((file) => { try { return readFileSync(join(root, file), 'utf8') } catch { return '' } }).join('\n')
const fromElsewhere = (name) => ownRegistry || ownScopes.has(name.split('/')[0]) || [...locked.matchAll(new RegExp(`https?://([^/"'\\s]+)/(?:[^"'\\s]*/)?${name.replaceAll(/[.*+?^$()|[\]\\]/gu, '\\$&').replace('/', '(?:/|%2[Ff])')}(?=[/@])`, 'gu'))].some(([, host]) => !/^registry\.(?:npmjs\.org|yarnpkg\.com)$/u.test(host))
const DAY = 86_400_000
async function upkeep(name) {
  try {
    const response = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2F')}`, { signal: AbortSignal.timeout(8_000) })
    if (!response.ok) return null
    const data = await response.json()
    const latest = data['dist-tags']?.latest
    return { latest, lastRelease: data.time?.[latest]?.slice(0, 10) ?? null, daysSince: data.time?.[latest] ? Math.round((Date.now() - Date.parse(data.time[latest])) / DAY) : null, versions: Object.keys(data.versions ?? {}).length, maintainers: data.maintainers?.length ?? null, deprecated: data.versions?.[latest]?.deprecated ?? null }
  } catch { return null }
}

/* ---- in a workspace: who asks for it and does not use it, and who uses it and does not ask */
const dirs = manifests.map(({ dir }) => dir).sort((a, b) => b.length - a.length)
const ownerOf = (file) => dirs.find((dir) => join(root, file).startsWith(`${dir}/`)) ?? root
const asksFor = new Map(manifests.map(({ dir, json }) => [dir, new Set(Object.keys({ ...json.dependencies, ...json.optionalDependencies, ...json.peerDependencies, ...json.devDependencies }))]))
const whose = (dir) => relative(root, dir) || 'the root'
const idle = [], borrowed = []
if (manifests.length > 1) for (const { name, from } of placed) {
  const seen = use.get(name)
  const places = [...new Set([...(seen ? [...seen.files, ...seen.testFiles, ...seen.mentions] : []), ...elsewhere(name)].map(ownerOf))]
  if (places.length === 0) continue
  for (const dir of from) {
    // Another package asked for in the same place may expect to find it there.
    const expected = [...asksFor.get(dir)].some((other) => other !== name && closures.has(other) && [...closures.get(other)].some((at) => name in (about(at).peerDependencies ?? {})))
    if (!places.includes(dir) && !expected) idle.push({ name, where: whose(dir) })
  }
  for (const dir of new Set([...(seen?.files ?? [])].map(ownerOf))) if (!asksFor.get(dir)?.has(name)) borrowed.push({ name, where: whose(dir), file: [...seen.files].find((file) => ownerOf(file) === dir) })
}

for (const { dir, json } of manifests) for (const name of Object.keys(json.dependencies ?? {})) {
  if (!ours.has(name) || name === json.name) continue
  if (![...sayOurs.get(name)].some((file) => ownerOf(file) === dir) && !elsewhere(name).some((place) => ownerOf(place) === dir)) idle.push({ name, where: whose(dir) })
}

// Before anything is called unused: does any other file say its name (a workflow, a page's settings, a template)?
for (const { name } of placed) {
  const seen = use.get(name)
  if ((seen && seen.files.size + seen.mentions.length + seen.testFiles.size > 0) || elsewhere(name).length > 0) continue
  const says = new RegExp(`(?<![\\w@/-])${name.replaceAll(/[.*+?^$()|[\]\\]/gu, '\\$&')}(?![\\w-])`, 'u')
  for (const path of others) if (says.test(readFileSync(path, 'utf8'))) usage(name).mentions.push(relative(root, path))
}

/** What Node or the browser does by itself by now. "Mostly" where the package does more: look at what is used of it. */
const PLATFORM = {
  rimraf: 'fs.rm(path, { recursive: true, force: true })', mkdirp: 'fs.mkdir(path, { recursive: true })', 'make-dir': 'fs.mkdir(path, { recursive: true })', 'node-fetch': 'fetch, from Node 18', 'cross-fetch': 'fetch, from Node 18', 'isomorphic-fetch': 'fetch, from Node 18', 'whatwg-fetch': 'fetch',
  'abort-controller': 'AbortController', 'form-data': 'mostly: FormData, from Node 18', 'object-assign': 'Object.assign', 'left-pad': 'String.padStart', 'array-flatten': 'Array.flat', 'array-uniq': 'new Set', 'lodash.clonedeep': 'mostly: structuredClone (not functions or prototypes)', 'rfdc': 'mostly: structuredClone', clone: 'mostly: structuredClone', 'lodash.get': 'optional chaining, when the path is known', 'lodash.isequal': 'util.isDeepStrictEqual in Node', 'deep-equal': 'util.isDeepStrictEqual in Node', 'fast-deep-equal': 'util.isDeepStrictEqual in Node (not in a browser)', 'lodash.groupby': 'Object.groupBy, from Node 21',
  chalk: 'mostly: util.styleText, from Node 20.12', picocolors: 'mostly: util.styleText, from Node 20.12', kleur: 'mostly: util.styleText, from Node 20.12', dotenv: 'mostly: node --env-file, from Node 20.6 (it expands no variables)', minimist: 'mostly: util.parseArgs, from Node 18.3', 'yargs-parser': 'mostly: util.parseArgs, from Node 18.3', 'strip-ansi': 'util.stripVTControlCharacters', 'uuid': 'crypto.randomUUID for version 4 only', 'querystring': 'URLSearchParams', 'url-parse': 'URL', 'url-join': 'mostly: new URL(path, base)', 'util.promisify': 'util.promisify', 'es6-promisify': 'util.promisify', pify: 'util.promisify', 'fs-extra': 'mostly: fs.cp, fs.rm, fs.mkdir', 'is-number': 'Number.isFinite', 'is-stream': 'instanceof Stream', 'string-replace-all': 'String.replaceAll', 'intersection-observer': 'IntersectionObserver', 'resize-observer-polyfill': 'ResizeObserver', 'promise-allsettled': 'Promise.allSettled', 'smoothscroll-polyfill': 'scroll-behavior',
}
/** One job, several packages that do it. Each inner list is one family: what belongs together counts once. */
const JOBS = {
  'dates and times': [['moment', 'moment-timezone'], ['dayjs'], ['date-fns', 'date-fns-tz', '@date-fns/tz'], ['luxon'], ['@js-temporal/polyfill', 'temporal-polyfill']],
  'calls over the network': [['axios'], ['got'], ['node-fetch', 'cross-fetch', 'isomorphic-fetch'], ['superagent'], ['ky'], ['request', 'request-promise'], ['ofetch'], ['needle']],
  'checking the shape of data': [['zod'], ['yup'], ['joi'], ['valibot'], ['ajv'], ['superstruct'], ['io-ts'], ['@sinclair/typebox'], ['class-validator'], ['arktype']],
  'small helpers': [['lodash', 'lodash-es'], ['underscore'], ['ramda'], ['remeda'], ['radash'], ['es-toolkit']],
  'made-up ids': [['uuid'], ['nanoid'], ['cuid', '@paralleldrive/cuid2'], ['ulid'], ['shortid']],
  'class names': [['clsx'], ['classnames'], ['classcat']],
  'state': [['redux', '@reduxjs/toolkit', 'react-redux'], ['zustand'], ['jotai'], ['recoil'], ['mobx', 'mobx-react', 'mobx-react-lite'], ['valtio'], ['xstate', '@xstate/react']],
  'fetching for the interface': [['@tanstack/react-query', 'react-query'], ['swr'], ['@apollo/client'], ['urql']],
  'forms': [['react-hook-form'], ['formik'], ['@tanstack/react-form'], ['final-form', 'react-final-form']],
  'icons': [['lucide-react'], ['react-icons'], ['@heroicons/react'], ['@phosphor-icons/react', 'phosphor-react'], ['@tabler/icons-react'], ['@fortawesome/react-fontawesome', '@fortawesome/fontawesome-svg-core'], ['@mui/icons-material']],
  'movement': [['framer-motion', 'motion'], ['gsap'], ['react-spring', '@react-spring/web'], ['animejs']],
  'charts': [['recharts'], ['chart.js', 'react-chartjs-2'], ['victory'], ['echarts', 'echarts-for-react'], ['apexcharts', 'react-apexcharts'], ['highcharts']],
  'passing messages on the screen': [['sonner'], ['react-hot-toast'], ['react-toastify'], ['notistack']],
  'markdown': [['marked'], ['markdown-it'], ['showdown'], ['remark', 'remark-parse', 'react-markdown'], ['micromark']],
  'logging': [['winston'], ['pino'], ['bunyan'], ['loglevel'], ['log4js']],
  'the database': [['prisma', '@prisma/client'], ['drizzle-orm'], ['typeorm'], ['sequelize'], ['knex'], ['kysely'], ['mikro-orm', '@mikro-orm/core']],
  'reading arguments': [['commander'], ['yargs'], ['minimist'], ['meow'], ['cac'], ['citty']],
  'colour in the terminal': [['chalk'], ['kleur'], ['picocolors'], ['colorette'], ['ansi-colors']],
  'finding files': [['glob'], ['fast-glob'], ['globby'], ['tinyglobby']],
  'ready-made components': [['@mui/material'], ['antd'], ['@chakra-ui/react'], ['@mantine/core'], ['react-bootstrap'], ['primereact']],
  'running tests': [['jest'], ['vitest'], ['mocha'], ['ava'], ['jasmine']],
  'the server': [['express'], ['fastify'], ['koa'], ['hono'], ['@hapi/hapi']],
}
const wanted = args._.length > 0 ? new Set(args._) : null
const rows = []
for (const { name, wanted: range, dir } of placed) {
  if (wanted !== null && !wanted.has(name)) continue
  const seen = use.get(name), json = dir === null ? {} : about(dir)
  const all = closures.get(name) ?? new Set()
  // What would go with it: held by nothing else that is asked for here.
  const alone = [...all].filter((at) => holders.get(at).length === 1)
  const scripts = [...all].filter((at) => ['preinstall', 'install', 'postinstall'].some((hook) => about(at).scripts?.[hook])).map((at) => about(at).name)
  rows.push({
    name, range, version: json.version ?? null, licence: typeof json.license === 'string' ? json.license : json.license?.type ?? null,
    files: seen ? [...seen.files] : [], testFiles: seen?.testFiles.size ?? 0, names: seen ? Object.fromEntries([...seen.names].filter(([, count], _, list) => count > 0 || list.length === 1).sort((a, b) => b[1] - a[1])) : {}, calls: seen?.calls ?? 0, places: seen?.places ?? [], typesOnly: seen?.typesOnly ?? false,
    // Its name in a string that is no import: a list of fonts, a plugin given by name. Something may load it from there.
    mentions: seen ? seen.mentions.filter((file) => !seen.files.has(file) && !seen.testFiles.has(file)) : [],
    platform: Object.hasOwn(PLATFORM, name) ? PLATFORM[name] : null,
    neededBy: [...(askers.get(name)?.values() ?? [])],
    elsewhere: elsewhere(name), kb: Math.round((dir === null ? 0 : sizeOf(dir)) / 1024), packages: all.size, aloneKb: Math.round(alone.reduce((sum, at) => sum + sizeOf(at), 0) / 1024), alonePackages: alone.length, installScripts: scripts,
    ...(args.online && !json.private && dir !== null && !fromElsewhere(name) ? { upkeep: await upkeep(name) } : {}),
  })
}
for (const name of wanted ?? []) if (!declared.has(name)) console.error(`${name} is not a dependency here${args.dev ? '' : ' (devDependencies need --dev)'}`)
const reach = (row) => row.files.length + row.neededBy.length + row.elsewhere.length + row.mentions.length
rows.sort((a, b) => reach(a) - reach(b) || Object.keys(a.names).length - Object.keys(b.names).length || b.aloneKb - a.aloneKb)

const twice = wanted !== null ? [] : Object.entries(JOBS).map(([job, families]) => ({ job, families: families.map((names) => names.filter((name) => declared.has(name))).filter((names) => names.length > 0) })).filter(({ families }) => families.length > 1)
  .map(({ job, families }) => { const homes = families.map((names) => new Set(names.flatMap((name) => declared.get(name).from)))
    // Asked for by one and the same package.json: nobody chose there. In two apps, each may have chosen.
    return { job, together: [...homes[0]].some((dir) => homes.slice(1).some((set) => set.has(dir))), packages: families.map((names) => ({ name: names[0], files: use.get(names[0])?.files.size ?? 0, askedIn: [...new Set(declared.get(names[0]).from.map(whose))] })) } })
  .sort((a, b) => Number(b.together) - Number(a.together))
if (args.json) console.log(JSON.stringify({ dependencies: rows, idle, borrowed, twice }, null, 1))
else {
  const size = (kb) => (kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} kB`)
  const line = (row) => {
    const names = Object.keys(row.names)
    const askedBy = row.neededBy.slice(0, 3).map(({ by, through, optional }) => `${by}${by === through ? '' : ` (in ${through})`}${optional ? ', for some of what it does' : ''}`).join('; ')
    const where = row.files.length === 0 && row.neededBy.length > 0 ? `KEEP unless its user goes too: not imported here, but expected by ${askedBy}` : row.files.length === 0 ? (row.testFiles > 0 ? `only in ${row.testFiles} test files` : row.elsewhere.length + row.mentions.length > 0 ? `not imported, but named in ${[...row.elsewhere, ...row.mentions].slice(0, 2).join(', ')}` : 'no use found (search for it by name before taking it out)') : `${names.length === 0 ? 'loaded whole' : `${names.length} name${names.length === 1 ? '' : 's'} (${names.slice(0, 5).join(', ')}${names.length > 5 ? ', ...' : ''})`} in ${row.files.length} file${row.files.length === 1 ? '' : 's'}${row.typesOnly ? ', types only' : ''}`
    return `- ${row.name} ${row.version ?? '(not installed)'}: ${where}.${row.platform ? ` The platform has it: ${row.platform}.` : ''} Brings ${size(row.aloneKb)} in ${row.alonePackages} package${row.alonePackages === 1 ? '' : 's'} nothing else needs${row.packages > row.alonePackages ? `, ${row.packages} in all` : ''}.${row.installScripts.length > 0 ? ` Runs code at install: ${row.installScripts.join(', ')}.` : ''}${row.licence === null ? ' No licence given.' : /GPL|SSPL|BUSL|UNLICENSED/iu.test(row.licence) ? ` Licence ${row.licence}.` : ''}${row.upkeep ? ` Last release ${row.upkeep.lastRelease}, ${row.upkeep.maintainers} maintainer${row.upkeep.maintainers === 1 ? '' : 's'}${row.upkeep.deprecated ? `, DEPRECATED: ${row.upkeep.deprecated}` : ''}.` : ''}`
  }
  if (wanted !== null) for (const row of rows) console.log(`${line(row)}\n${Object.entries(row.names).map(([name, count]) => `    ${name} ${count}x`).slice(0, 25).join('\n')}\n  Places: ${row.places.join(', ')}${row.elsewhere.length + row.mentions.length > 0 ? `\n  Also named in: ${[...row.elsewhere, ...row.mentions].join(', ')}` : ''}\n`)
  else {
    console.log(`${rows.length} dependencies. Least used first; size is on disk and not in a bundle.${ts === null ? '\nRead without TypeScript, so the counts are close and not exact.' : ''}\n`)
    for (const row of rows.slice(0, Number(args.top ?? 60))) console.log(line(row))
    if (twice.length > 0) console.log(`\n## Two for one job: ${twice.length}\nGoing by their names only. Read where each is used: one may be the old way that was never taken out.\n${twice.map(({ job, together, packages }) => `- ${job}: ${packages.map(({ name, files, askedIn }) => `${name} (${files} file${files === 1 ? '' : 's'}${together ? '' : `, in ${askedIn.slice(0, 2).join(', ')}`})`).join(', ')}${together ? ', asked for by one package.json' : ''}`).join('\n')}`)
    if (idle.length > 0) console.log(`\n## Asked for where it is not used\nUsed elsewhere in the workspace, so only the line in this package.json can go.\n${idle.map(({ name, where }) => `- ${name} in ${where}`).join('\n')}`)
    if (borrowed.length > 0) console.log(`\n## Used where it is not asked for\nWorks only because another package happens to bring it.\n${borrowed.map(({ name, where, file }) => `- ${name} in ${where} (${file})`).join('\n')}`)
  }
}
