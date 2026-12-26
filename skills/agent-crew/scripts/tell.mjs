#!/usr/bin/env node
/* What does this branch change for everybody else? Writes the message that goes to those still working: what is gone, what has
 * another shape, what is new, and who uses it.
 *   node tell.mjs <branch> [--base origin/main] [--to <branch>,<branch>] [--root <repo>] [--json]
 * With --to it also looks in those branches for uses of what is gone or changed. Reads TypeScript and JavaScript exports,
 * environment variables, package.json and new migrations. */
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fail, findTypeScript, parseArgs } from './shared.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['json'], values: ['base', 'to', 'root'] })
if (args._.length !== 1) fail('give one branch', { help: true })
const root = resolve(args.root ?? '.')
const ts = findTypeScript(root)
const git = (...a) => { const r = spawnSync('git', ['-C', root, '-c', 'core.quotepath=off', ...a], { encoding: 'utf8', maxBuffer: 1 << 30 }); return r.status === 0 ? r.stdout : null }
const commitOf = (name) => (git('rev-parse', '--verify', '--quiet', `${name}^{commit}`) ?? git('rev-parse', '--verify', '--quiet', `origin/${name}^{commit}`) ?? '').trim()
const branch = commitOf(args._[0]), baseName = args.base ?? ['origin/HEAD', 'origin/main', 'origin/master', 'main', 'master'].find((name) => commitOf(name) !== '')
if (branch === '') fail(`no such branch: ${args._[0]}`)
if (baseName === undefined || commitOf(baseName) === '') fail('no base to compare with: give --base <branch>')
const start = (git('merge-base', commitOf(baseName), branch) ?? '').trim()
if (start === branch) fail(`${args._[0]} is already in ${baseName}: give the commit before it was merged as --base`)

const CODE = /\.[cm]?[jt]sx?$/u, TEST = /\.(?:test|spec|stories|d)\.|__tests__|(?:^|\/)(?:dist|build|generated)\//u
const files = (git('diff', '--name-status', '--no-renames', '--no-ext-diff', start, branch) ?? '').split('\n').filter(Boolean).map((row) => { const [how, file] = row.split('\t'); return { how, file } })
const read = (at, file) => git('show', `${at}:${file}`)

/** Without TypeScript to read with: exports as they are usually written, each up to where its body or value begins. */
function plainly(text) {
  const found = new Map()
  const bare = text.replaceAll(/\/\*[\s\S]*?\*\//gu, '').replaceAll(/(^|[^:'"`])\/\/[^\n]*/gu, '$1')
  for (const match of bare.matchAll(/^export\s+(default\s+)?((?:async\s+)?(?:function\*?|class|const|let|var|interface|type|enum)\s+([\w$]+)[^\n]*)/gmu)) {
    const rest = bare.slice(match.index).split('\n')
    // An interface or a type is its shape, all of it; a function is what stands before its body.
    const whole = /^(?:interface|type|enum)/u.test(match[2]) ? rest.slice(0, Math.max(1, rest.findIndex((row) => /^\}/u.test(row)) + 1)).join(' ') : match[2].replace(/(\)\s*(?::[^={]+)?)\s*(?:\{|=>).*$/u, '$1')
    found.set(match[1] ? 'default' : match[3], whole.replaceAll(/\s+/gu, ' ').replace(/^export (?:default )?/u, '').trim())
  }
  for (const match of bare.matchAll(/^\s*(?:module\.)?exports\.([\w$]+)\s*=\s*([^\n]*)/gmu)) found.set(match[1], `${match[1]} = ${match[2].replace(/(\))\s*(?:\{|=>).*$/u, '$1').trim()}`)
  for (const match of bare.matchAll(/^\s*module\.exports\s*=\s*(?:\{([^}]*)\}|([^\n]+))/gmu)) if (match[1] !== undefined) for (const one of match[1].split(',').map((part) => part.trim()).filter(Boolean)) { const name = one.split(/[\s:(]/u)[0]; if (/^[\w$]+$/u.test(name)) found.set(name, name) } else found.set('default', match[2].replace(/(\))\s*(?:\{|=>).*$/u, '$1').trim())
  for (const match of bare.matchAll(/^export\s+(?:type\s+)?\{([^}]*)\}/gmu)) for (const one of match[1].split(',').map((name) => name.trim()).filter(Boolean)) { const name = one.split(/\s+as\s+/u).at(-1).replace(/^type\s+/u, ''); found.set(name, name) }
  return found
}

/** Every exported name with its shape: the declaration without what is inside the functions. */
function exportsOf(file, text) {
  const found = new Map()
  if (text === null) return found
  if (ts === null) return plainly(text)
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, /x$/u.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const tidy = (one) => one.replaceAll(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu, '').replaceAll(/\s+/gu, ' ').replaceAll(/,(?= ?[)}\]])/gu, '').trim()
  const head = (node) => {
    if (node === undefined) return ''
    if (node.body !== undefined && ts.isFunctionLike(node)) return tidy(text.slice(node.getStart(source), node.body.getStart(source))).replace(/=>$/u, '').replace(/^export (?:default )?/u, '').trim() + gives(node)
    if (ts.isClassDeclaration(node)) return tidy(`class ${node.name?.text ?? ''} { ${node.members.filter((member) => !member.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.PrivateKeyword) && !(member.name && ts.isPrivateIdentifier(member.name))).map((member) => (member.body ? head(member) : member.getText(source))).join('; ')} }`)
    return tidy(node.getText(source)).replace(/^export (?:default )?(?:declare )?/u, '')
  }
  const locals = new Map()
  /** What a function gives back when nobody wrote it down: the fields of the objects it returns. */
  const gives = (fn) => {
    if (fn.type !== undefined || fn.body === undefined) return ''
    const shapes = new Set()
    const fields = (one) => { let node = one; while (node && (ts.isParenthesizedExpression(node) || ts.isAwaitExpression(node) || ts.isAsExpression(node))) node = node.expression; if (node && ts.isObjectLiteralExpression(node)) shapes.add(`{ ${node.properties.map((prop) => (prop.name ? prop.name.getText(source) : prop.getText(source))).join(', ')} }`) }
    if (!ts.isBlock(fn.body)) fields(fn.body)
    else { const walk = (node) => { if (ts.isReturnStatement(node)) fields(node.expression); if (!ts.isFunctionLike(node)) ts.forEachChild(node, walk) }; ts.forEachChild(fn.body, walk) }
    return shapes.size > 0 ? ` gives ${[...shapes].join(' or ')}` : ''
  }
  for (const node of source.statements) {
    const out = node.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword), whole = node.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.DefaultKeyword)
    if (ts.isVariableStatement(node)) for (const one of node.declarationList.declarations) {
      const value = one.initializer
      const shape = value !== undefined && ts.isFunctionLike(value) ? `${one.name.getText(source)}${one.type ? `: ${tidy(one.type.getText(source))}` : ''} = ${head(value)}` : one.type ? `${one.name.getText(source)}: ${tidy(one.type.getText(source))}` : tidy(one.getText(source))
      if (!ts.isIdentifier(one.name)) continue
      locals.set(one.name.text, shape)
      if (out) found.set(one.name.text, shape)
    } else if (node.name !== undefined && ts.isIdentifier(node.name)) { locals.set(node.name.text, head(node)); if (out) found.set(whole ? 'default' : node.name.text, head(node)) }
    else if (out && whole) found.set('default', head(node))
    else if (ts.isExportAssignment(node)) found.set('default', tidy(node.expression.getText(source)))
  }
  // CommonJS says the same in other words.
  for (const node of source.statements) {
    if (!ts.isExpressionStatement(node) || !ts.isBinaryExpression(node.expression) || node.expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken) continue
    const { left, right } = node.expression, to = left.getText(source)
    const shape = (one, name) => (ts.isIdentifier(one) ? locals.get(one.text) ?? one.text : ts.isFunctionLike(one) ? `${name} = ${head(one)}` : tidy(one.getText(source)))
    if (to === 'module.exports' && ts.isObjectLiteralExpression(right)) for (const prop of right.properties) { if (prop.name !== undefined) { const name = prop.name.getText(source); found.set(name, ts.isPropertyAssignment(prop) ? shape(prop.initializer, name) : ts.isShorthandPropertyAssignment(prop) ? locals.get(name) ?? name : head(prop)) } }
    else if (to === 'module.exports') found.set('default', shape(right, 'module.exports'))
    else { const name = /^(?:module\.)?exports\.([\w$]+)$/u.exec(to)?.[1]; if (name) found.set(name, shape(right, name)) }
  }
  for (const node of source.statements) if (ts.isExportDeclaration(node) && node.exportClause === undefined && node.moduleSpecifier !== undefined) found.set(`* from ${node.moduleSpecifier.getText(source)}`, 'everything of it')
  for (const node of source.statements) if (ts.isExportDeclaration(node) && node.exportClause !== undefined && ts.isNamedExports(node.exportClause)) for (const one of node.exportClause.elements) found.set(one.name.text, (node.moduleSpecifier === undefined ? locals.get((one.propertyName ?? one.name).text) : `from ${node.moduleSpecifier.getText(source)}`) ?? one.name.text)
  return found
}
const users = (at, name, own) => (git('grep', '-lwF', '-e', name, at, '--', '*.ts', '*.tsx', '*.js', '*.jsx', '*.mjs', '*.vue', '*.svelte') ?? '').split('\n').filter(Boolean).map((row) => row.slice(at.length + 1)).filter((file) => file !== own)

const gone = [], changed = [], fresh = [], inside = [], unread = []
/** Tests, words for people and what tools make are nobody's to import. */
const QUIET = /\.(?:md|mdx|txt|snap|lock|png|jpe?g|svg|gif|webp|ico|woff2?)$|(?:^|\/)(?:package\.json|pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/u
for (const { file } of files) {
  if (TEST.test(file)) continue
  if (!CODE.test(file)) { if (!QUIET.test(file)) unread.push(file); continue }
  const was = exportsOf(file, read(start, file)), is = exportsOf(file, read(branch, file))
  for (const [name, shape] of was) if (!is.has(name)) gone.push({ file, name, shape }); else if (is.get(name) !== shape) changed.push({ file, name, was: shape, is: is.get(name) })
  if (was.size === 0 && is.size === 0) unread.push(file)
  if (was.size > 0 && [...was].every(([name, shape]) => is.get(name) === shape)) inside.push(file)
  for (const [name, shape] of is) if (!was.has(name)) fresh.push({ file, name, shape })
}
const without = (shape, name) => shape.split(/(?<![\w$])|(?![\w$])/u).filter((word) => word !== name).join('')
for (const one of [...gone]) {
  // The same name in another file has moved; the same shape under another name in the same file was renamed.
  const moved = fresh.find(({ name, file }) => name === one.name && name !== 'default' && file !== one.file)
  const renamed = fresh.find(({ name, file, shape }) => file === one.file && name !== one.name && without(shape, name) === without(one.shape, one.name))
  if (moved !== undefined) one.now = `moved to ${moved.file}`
  else if (renamed !== undefined) one.now = `is now ${renamed.name}`
}
const touchedBy = new Map()
const touched = (commit) => { if (!touchedBy.has(commit)) touchedBy.set(commit, new Set((git('diff', '--name-only', '--no-ext-diff', '--relative', '-z', start, commit, '--') ?? '').split('\0').filter(Boolean))); return touchedBy.get(commit) }
const others = (args.to ?? '').split(',').filter(Boolean).map((name) => ({ name, commit: commitOf(name) }))
for (const { name, commit } of others) if (commit === '') fail(`no such branch: ${name}`)
for (const one of [...gone, ...changed]) {
  if (one.name === 'default' || one.name.startsWith('* ')) continue
  one.users = users(start, one.name, one.file).filter((file) => !TEST.test(file)).length
  // Only what the other branch wrote or changed itself: its old uses are mended by this branch already, in the files it did not touch.
  one.hits = others.flatMap(({ name, commit }) => { const own = touched(commit), list = users(commit, one.name, one.file).filter((file) => own.has(file)); return list.length > 0 ? [{ branch: name, files: list }] : [] })
}
const setIn = (at) => new Set((git('grep', '-ohE', '(process\\.env|import\\.meta\\.env)\\.[A-Z][A-Z0-9_]+', at, '--', '*.ts', '*.tsx', '*.js', '*.mjs') ?? '').split('\n').filter(Boolean).map((row) => row.split('.').at(-1)))
const envWas = setIn(start), env = [...setIn(branch)].filter((name) => !envWas.has(name))
const depsOf = (at, file) => { try { const p = JSON.parse(read(at, file)); return { ...p.dependencies, ...p.devDependencies, ...p.peerDependencies } } catch { return {} } }
const deps = files.filter(({ file }) => /(?:^|\/)package\.json$/u.test(file)).flatMap(({ file }) => { const was = depsOf(start, file), is = depsOf(branch, file); return [...Object.keys(is).filter((name) => was[name] !== is[name]).map((name) => `${name} ${was[name] ? `${was[name]} to ` : ''}${is[name]}`), ...Object.keys(was).filter((name) => !(name in is)).map((name) => `${name} taken out`)] })
const migrations = files.filter(({ how, file }) => how === 'A' && /migrations?\/|\.sql$/u.test(file)).map(({ file }) => file)

if (args.json) { console.log(JSON.stringify({ branch: args._[0], base: baseName, gone, changed, new: fresh, sameShapeOtherInsides: inside, unread, env, dependencies: deps, migrations }, null, 1)); process.exit(0) }
const by = (one) => `${one.users ? `, used in ${one.users} file${one.users === 1 ? '' : 's'}` : ''}${(one.hits ?? []).map(({ branch: name, files: list }) => `\n    ${name} uses it in what it changed: ${list.slice(0, 4).join(', ')}${list.length > 4 ? ` and ${list.length - 4} more` : ''}`).join('')}`
const cut = (text) => (text.length > 220 ? `${text.slice(0, 217)}...` : text)
/** Only where two shapes part, with a few words round it to know the place by. */
const parted = (one, other) => {
  const [a, b] = [one, other].map((text) => text.split(/(?<=[\s;,{}()])/u))
  let head = 0, tail = 0
  while (head < a.length && a[head] === b[head]) head += 1
  while (tail < Math.min(a.length, b.length) - head && a.at(-1 - tail) === b.at(-1 - tail)) tail += 1
  const show = (list) => { const middle = list.slice(head, list.length - tail).join('').trim(); return cut(`${head > 6 ? '... ' : ''}${list.slice(Math.max(0, head - 6), head).join('')}${middle === '' ? '[nothing]' : `[${middle}]`}${tail > 0 ? ` ${list.slice(list.length - tail, list.length - tail + 3).join('')}${tail > 3 ? '...' : ''}` : ''}`) }
  return one.length + other.length < 240 ? [one, other] : [show(a), show(b)]
}
const part = (title, list, line, most = 25) => { if (list.length > 0) console.log(`\n## ${title}\n${list.slice(0, most).map(line).join('\n')}${list.length > most ? `\n- and ${list.length - most} more (--json)` : ''}`) }
console.log(`# What ${args._[0]} changes for the others\n\n${files.length} files against ${baseName}.${gone.length + changed.length === 0 ? ` No exported name is gone, and none has another shape as far as it is written down${ts === null ? ' (read without TypeScript, so roughly)' : ''}.` : ''}`)
part('Gone', gone, (one) => `- \`${one.name}\` (${one.file})${one.now ? `: ${one.now}` : ''}${by(one)}`)
part('Another shape', changed, (one) => `- \`${one.name}\` (${one.file})${by(one)}\n    was: ${parted(one.was, one.is)[0]}\n    is:  ${parted(one.was, one.is)[1]}`)
part('New, use it rather than writing your own', fresh.filter((one) => !gone.some(({ now }) => now === `is now ${one.name}`)), (one) => `- \`${one.name}\` (${one.file}): ${cut(one.shape)}`, 15)
part('Same shape, other insides (it may do something else now)', inside, (one) => `- ${one}`, 12)
part('Not read, look yourself', unread, (one) => `- ${one}`, 12)
part('Set up again', [...deps.map((one) => `package: ${one}`), ...env.map((one) => `environment: ${one}`), ...migrations.map((one) => `migration: ${one}`)], (one) => `- ${one}`)
