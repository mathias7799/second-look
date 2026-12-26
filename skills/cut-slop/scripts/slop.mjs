#!/usr/bin/env node
/* Code that is there and does nothing for anybody: candidates, sorted by how often such a thing really can go.
 *   node slop.mjs [--root <project>] [--diff <git ref>] [--only <kind>,<kind>] [--top 12] [--json]
 * --diff looks only at the lines written since the branch left <git ref>: the clean-up before a change is handed over.
 * Reads TypeScript, JavaScript and component scripts; changes nothing. Names are counted over the whole project, so a name
 * that is put together from pieces, or used by somebody outside, can look unused: search before taking anything out. */
import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { TEST, notRead, readCode } from './code.mjs'
import { changedSince, fail, parseArgs, projectTypeScript, whole } from './shared.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['json'], values: ['root', 'diff', 'only', 'top'] })
const root = resolve(args.root ?? '.'), top = whole(args, 'top', 12)
const ts = projectTypeScript(root), K = ts.SyntaxKind
const code = readCode(root, { tests: true })
if (code.files.size === 0) fail(`no TypeScript or JavaScript in ${root}`)
const changed = changedSince(root, args.diff)
/** file -> the stretches of it that are new. A file git does not know yet is new from end to end. */
const fresh = new Map()
if (changed !== null) {
  const start = spawnSync('git', ['-C', root, 'merge-base', args.diff, 'HEAD'], { encoding: 'utf8' }).stdout.trim()
  let file = null
  for (const row of spawnSync('git', ['-C', root, '-c', 'core.quotepath=off', 'diff', '-U0', '--no-ext-diff', '--no-color', '--relative', start, '--'], { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout.split('\n')) {
    if (row.startsWith('+++ ')) { file = row.slice(4).replace(/^b\//u, '').replace(/\t$/u, ''); fresh.set(file, []) }
    const hunk = file !== null && /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/u.exec(row)
    if (hunk) { const from = Number(hunk[1]), count = Number(hunk[2] ?? 1); if (count > 0) fresh.get(file).push([from, from + count - 1]) }
  }
}
const isNew = (file, line, end) => changed === null || (changed.has(file) && (!fresh.has(file) || fresh.get(file).some(([from, to]) => from <= end && to >= line)))

/** From the surest down. */
const KINDS = {
  'nobody-home': ['A comment over nothing', 'two doc comments in a row: the first lost what it was written for. Move it or drop it'],
  'twice-over': ['The same thing asked twice', 'both sides of ??, || or && are the same, or a value is made only to be returned'],
  'silenced': ['A name kept quiet', '`void name` only to stop a warning: nobody reads it, so who gives it?'],
  'never-named': ['Named once, where it is made', 'a function, constant, type or method whose name stands nowhere else in the project'],
  'only-tests': ['Used by tests alone', 'no product file uses it: it goes with its test, or the test is a wish'],
  'never-said': ['A text nobody shows', 'its key stands nowhere else, and no key put together from pieces could be it'],
  'never-worn': ['A style nothing wears', 'a class, animation or CSS variable that no other line names'],
  'passed-on': ['Exported again for no reason', 'imported only to be exported, though this is no entry of a package'],
  'never-given': ['An option nobody gives', 'optional, and its name is never set anywhere'],
  'never-read': ['A field nobody reads', 'filled or declared, and its name is never read anywhere'],
  'another-name': ['A second name for the same thing', '`const a = b`, and nothing more'],
  'only-calls': ['A function that only calls another', 'the same arguments, handed on'],
  'told-change': ['A comment about the change and not about the code', 'only on --diff: "we first tried", "used to", "now uses". Who reads the code next year needs what holds, the rest belongs in the commit'],
  'told-long': ['A comment that tells a story', 'long, and in the past tense: about half of these can be cut to the one line that must hold today'],
  'essay': ['A long comment', 'one in three can be cut; the others earn their length'],
  'left-behind': ['Files a tool or an agent left', 'plans, summaries and backups in the tree'],
  'forced-type': ['ASK: a type forced through', '`as unknown as`, `as any`, @ts-ignore without a reason: the type is wrong, or the code'],
  'swallowed': ['ASK: an error nobody hears of', 'a catch that does nothing and gives no reason. Usually a bug and seldom slop'],
}
const only = args.only === undefined ? null : new Set(args.only.split(','))
for (const kind of only ?? []) if (!(kind in KINDS)) fail(`no such kind: ${kind}. There are: ${Object.keys(KINDS).join(', ')}`)
const found = []
const add = (kind, file, line, end, what) => { if ((only === null || only.has(kind)) && isNew(file, line, end)) found.push({ kind, file, line, end, what }) }

/* ---- every name in the project, and what is done with it */
const names = new Map()
const about = (name) => { let one = names.get(name); if (one === undefined) names.set(name, one = { made: 0, set: 0, read: 0, files: new Set(), product: new Set(), text: 0, handed: 0 }); return one }
/** Files a package gives out: what is exported there is for others, whom nobody here can count. */
const entries = new Set()
for (const { dir, exports, main } of code.packages.values()) {
  const all = []; const take = (value) => (typeof value === 'string' ? all.push(value) : value && typeof value === 'object' ? Object.values(value).forEach(take) : undefined); take(exports ?? main ?? 'index'); if (main) all.push(main)
  for (const one of all) for (const path of [one, one.replace(/(^|\/)(?:dist|build|lib)\//u, '$1src/')]) entries.add(join(dir, path).replace(/\.[cm]?[jt]sx?$/u, ''))
}
const isEntry = (file) => { const bare = file.replace(/\.[cm]?[jt]sx?$/u, ''); return entries.has(bare) || /(?:^|\/)index$/u.test(bare) || [...entries].some((one) => one.includes('*') && new RegExp(`^${one.replaceAll(/[.+?^${}()|[\]\\]/gu, '\\$&').replace('*', '.*')}$`, 'u').test(bare)) }
let kitParts = 0, outside = 0
/** A package that others can install has users nobody sees from here. */
const given = new Map(), published = (file) => {
  const dir = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '.'
  if (!given.has(dir)) {
    let answer
    try { const p = JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8')); answer = p.private !== true && Boolean(p.name && p.version && (p.exports || p.main || p.module)) } catch { answer = dir === '.' ? false : published(dir) }
    given.set(dir, answer)
  }
  return given.get(dir)
}
/** What tests lean on is there for tests. */
const forTests = /(?:^|\/)(?:testing|test-?(?:utils?|helpers?|kit|support)|testkit|fixtures?|fakes?|mocks?|stubs?)(?:\/|\.)|(?:^|\/)(?:fake|mock|stub)-|testkit/iu
const trees = new Map(), strings = new Map(), pieces = []
for (const [file, text] of code.files) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, /x$/u.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  trees.set(file, source)
  const test = TEST.test(file)
  const visit = (node) => {
    // `t(`${kind}.title`)`: any key that begins and ends so may be the one.
    if (ts.isTemplateExpression(node)) pieces.push([node.head.text, node.templateSpans.at(-1).literal.text])
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === K.PlusToken) { if (ts.isStringLiteralLike(node.left)) pieces.push([node.left.text, '']); if (ts.isStringLiteralLike(node.right)) pieces.push(['', node.right.text]) }
    if (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) { if (node.text.length < 200) strings.set(node.text, (strings.get(node.text) ?? 0) + 1) }
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) {
      const up = node.parent, one = about(node.text)
      one.files.add(file); if (!test) one.product.add(file)
      const declares = up.name === node && (ts.isFunctionDeclaration(up) || ts.isMethodDeclaration(up) || ts.isVariableDeclaration(up) || ts.isPropertySignature(up) || ts.isPropertyDeclaration(up) || ts.isMethodSignature(up) || ts.isParameter(up) || ts.isClassDeclaration(up) || ts.isInterfaceDeclaration(up) || ts.isTypeAliasDeclaration(up) || ts.isGetAccessor(up) || ts.isEnumMember?.(up))
      const gives = (up.name === node && (ts.isPropertyAssignment(up) || ts.isShorthandPropertyAssignment(up) || ts.isJsxAttribute(up))) || (ts.isPropertyAccessExpression(up) && up.name === node && ts.isBinaryExpression(up.parent) && up.parent.left === up && up.parent.operatorToken.kind === K.EqualsToken)
      if (declares) one.made += 1
      else if (gives) one.set += 1
      // Handed on by a file that does not use it is not used either.
      else if (ts.isExportSpecifier(up) && up.parent.parent.moduleSpecifier !== undefined) { one.handed += 1; one.files.add(file) }
      // Fetched is not used: whoever uses it says the name once more.
      else if (ts.isImportSpecifier(up) && up.propertyName === undefined) one.files.add(file)
      else one.read += 1
      // `{ a }` gives and reads at once; so does taking a field out by its name.
      if (ts.isShorthandPropertyAssignment(up)) one.read += 1
    } else if (ts.isStringLiteralLike(node) && /^[\w$-]{3,60}$/u.test(node.text)) { const one = about(node.text); one.text += 1; one.files.add(file); if (!test) one.product.add(file) }
    ts.forEachChild(node, visit)
  }
  visit(source)
}
/** Names said in files that are no code: a workflow, a page, a manifest. */
let elsewhere = null
const saidElsewhere = (name) => {
  if (elsewhere === null) {
    const words = new Set(), walk = (dir) => { for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      if (['node_modules', '.git', 'dist', 'build', 'coverage'].includes(entry.name)) continue
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (/\.(?:json|ya?ml|html|vue|svelte|astro|mdx|sh|toml|service|conf|py|sql|graphql|proto)$/u.test(entry.name) && !/lock/u.test(entry.name) && (statSync(join(root, path), { throwIfNoEntry: false })?.size ?? 1e9) < 400_000) for (const [word] of readFileSync(join(root, path), 'utf8').matchAll(/[A-Za-z_$][\w$]{2,}/gu)) words.add(word)
    } }
    walk('.')
    elsewhere = words
  }
  return elsewhere.has(name)
}

/* ---- one file at a time */
/** In a comment written today these tell of today's work. In an old one they mostly do not, so they are asked for on a branch only. */
const CHANGE = /\b(?:(?:we|i) (?:first|tried|now|changed|moved|decided)|first (?:tried|attempt|version)|used to\b(?! (?:be able|\w+ (?:the|a|an)\b))|previously|formerly|instead of the old|the old (?:way|version|one|code)|(?:was|were|has been|have been) (?:changed|moved|renamed|replaced|refactored|rewritten|removed)|changed (?:from|to)|as (?:requested|discussed)|per (?:the )?(?:review|feedback|request)|refactored|(?:bug)?fix(?:ed|es)? (?:the |a )?(?:bug|issue|problem)|newly added|no longer needed)\b/iu

/** What happened, and not what is. Single words such as "no longer" or "replaced" mostly describe today, so only length and tense count. */
const PAST = /\b(?:had|was|were|did|used to|came|went|found|made|took|grew|got|kept|left|meant|cost)\b/giu

for (const [file, source] of trees) {
  const text = source.text, test = TEST.test(file)
  const at = (position) => source.getLineAndCharacterOfPosition(position).line + 1
  const range = (node) => [at(node.getStart(source)), at(node.getEnd())]
  const say = (kind, node, what) => add(kind, file, ...range(node), what)
  const uses = (name) => { const one = names.get(name); return one === undefined ? 0 : one.set + one.read + one.text }
  const outside = (name) => [...(names.get(name)?.files ?? [])].some((other) => other !== file)
  const exported = (node) => node.modifiers?.some(({ kind }) => kind === K.ExportKeyword) === true
  const imported = new Set()
  /** Database tables and their like are read by the framework, all of a file at once. */
  const taken = (node) => ts.isVariableDeclaration(node) && node.initializer && /^(?:(?:pg|mysql|sqlite|singlestore)(?:Table|View|Enum|Schema)\w*|relations|defineRelations|createTable|\w+\.(?:enum|table|view))\b/u.test(node.initializer.getText(source))
  /** The parts of a kit that is copied in whole (shadcn and its like): what is unused costs nothing and comes back with the next copy. */
  const kit = /(?:^|\/)ui\//u.test(file) && /from ['"](?:@radix-ui\/|radix-ui|@base-ui|class-variance-authority|@headlessui\/|cmdk|vaul)/u.test(text)
  /** Names that hold one thing for good: a second name for them narrows nothing and keeps nothing. */
  const steady = new Set()
  for (const node of source.statements) { if (ts.isFunctionDeclaration(node) && node.name) steady.add(node.name.text); if (ts.isVariableStatement(node) && node.declarationList.flags & ts.NodeFlags.Const) for (const one of node.declarationList.declarations) if (ts.isIdentifier(one.name)) steady.add(one.name.text) }
  for (const node of source.statements) if (ts.isImportDeclaration(node) && node.importClause) { const { name, namedBindings } = node.importClause; if (name) imported.add(name.text); if (namedBindings && ts.isNamedImports(namedBindings)) for (const one of namedBindings.elements) imported.add(one.name.text) }
  for (const name of imported) steady.add(name)

  /** A file that is there to gather others, by the look of it. */
  const barrel = source.statements.filter((node) => ts.isExportDeclaration(node) && node.moduleSpecifier).length >= Math.max(4, source.statements.length * 0.6)

  /** A function that hands its own arguments on, all of them and in order, and does nothing else. */
  const handsOn = (fn) => {
    let body = fn.body
    if (body === undefined) return null
    if (ts.isBlock(body)) { if (body.statements.length !== 1) return null; const [only] = body.statements; body = ts.isReturnStatement(only) || ts.isExpressionStatement(only) ? only.expression : undefined }
    while (body && (ts.isAwaitExpression(body) || ts.isParenthesizedExpression(body) || ts.isVoidExpression(body))) body = body.expression
    if (body === undefined || !ts.isCallExpression(body)) return null
    const params = fn.parameters.map(({ name, dotDotDotToken, initializer }) => (ts.isIdentifier(name) && !initializer ? `${dotDotDotToken ? '...' : ''}${name.text}` : null))
    const given = body.arguments.map((arg) => (ts.isIdentifier(arg) ? arg.text : ts.isSpreadElement(arg) && ts.isIdentifier(arg.expression) ? `...${arg.expression.text}` : null))
    // `(store, id) => store.staff.get(id)` hands on too: its first argument is whom it asks.
    const callee = body.expression.getText(source), first = /^([\w$]+)[.?]/u.exec(callee)?.[1]
    const rest = params[0] !== null && params[0] === first ? params.slice(1) : params
    if (rest.length === 0 && params.length === 0) return null
    return rest.length === given.length && rest.every((one, i) => one !== null && one === given[i]) && callee.length < 60 && (/^[\w$]+$/u.test(callee) || (params[0] !== null && first === params[0] && /^[\w$]+(?:\??\.[\w$]+)+$/u.test(callee)) || /^this\.[\w$]+$/u.test(callee)) && !(fn.type && ts.isTypePredicateNode(fn.type)) ? callee : null
  }
  /** Declared by name here. A shape written on the spot describes what somebody else sends. */
  const ours = (node) => { for (let up = node.parent; up; up = up.parent) { if (ts.isInterfaceDeclaration(up)) return !up.heritageClauses; if (ts.isTypeAliasDeclaration(up)) return true; if (ts.isAsExpression(up) || ts.isFunctionLike(up) || ts.isVariableDeclaration(up)) return false } return false }
  const built = (key) => pieces.some(([head, tail]) => head.length + tail.length > 2 && key.startsWith(head) && key.endsWith(tail) && key.length > head.length + tail.length)
  /** When most of a list is said nowhere, somebody goes through the whole of it. */
  const lists = new Map(), walked = (list) => { if (!lists.has(list)) { const keys = list.properties.filter((one) => ts.isPropertyAssignment(one) && ts.isStringLiteralLike(one.name)).map((one) => one.name.text), quiet = keys.filter((key) => (strings.get(key) ?? 0) <= 1 && !built(key)).length; lists.set(list, quiet > keys.length * 0.4) } return lists.get(list) }
  const visit = (node, depth) => {
    if (ts.isExpressionStatement(node) && ts.isVoidExpression(node.expression) && ts.isIdentifier(node.expression.expression) && !ts.isForOfStatement(node.parent)) say('silenced', node, node.expression.expression.text)
    // A list of texts by key: `'cart.empty': 'Nothing yet'`.
    if (ts.isPropertyAssignment(node) && ts.isStringLiteralLike(node.name) && /^[\w-]+(?:\.[\w-]+)+$/u.test(node.name.text) && !/\.(?:[jt]sx?|json|css|md|png|svg|com|dk|org|net|io)$/u.test(node.name.text) && (strings.get(node.name.text) ?? 0) <= 1 && !built(node.name.text) && !saidElsewhere(node.name.text) && !walked(node.parent)) say('never-said', node, node.name.text)
    if (ts.isExportDeclaration(node) && node.exportClause && ts.isNamedExports(node.exportClause) && !isEntry(file) && !barrel && !node.exportClause.elements.some(({ name }) => name.text === 'default')) {
      const on = node.moduleSpecifier !== undefined ? node.exportClause.elements : node.exportClause.elements.filter(({ name, propertyName }) => imported.has((propertyName ?? name).text))
      if (on.length > 0) say('passed-on', node, on.map(({ name }) => name.text).join(', '))
    }
    if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) && node.name && !test) { const other = handsOn(node); if (other !== null && !node.modifiers?.some(({ kind }) => kind === K.OverrideKeyword) && !(ts.isMethodDeclaration(node) && ts.isClassDeclaration(node.parent) && node.parent.heritageClauses)) say('only-calls', node, `${node.name.getText(source)} only calls ${other}; named ${uses(node.name.text)}x elsewhere`) }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const { initializer } = node
      if (ts.isArrowFunction(initializer) && !test) { const other = handsOn(initializer); if (other !== null) say('only-calls', node.parent.parent, `${node.name.text} only calls ${other}; named ${uses(node.name.text)}x elsewhere`) }
      if (ts.isIdentifier(initializer) && !['undefined', 'NaN', 'Infinity'].includes(initializer.text) && node.parent.flags & ts.NodeFlags.Const && !node.type && !test && steady.has(initializer.text)) say('another-name', node.parent.parent, `${node.name.text} is ${initializer.text}`)
    }
    if (ts.isTypeAliasDeclaration(node) && ts.isTypeReferenceNode(node.type) && !node.type.typeArguments && !node.typeParameters && ts.isIdentifier(node.type.typeName) && !isEntry(file)) say('another-name', node, `type ${node.name.text} is ${node.type.typeName.text}`)

    // Named once in the whole project. Overrides, lifecycle hooks and handlers are called by others under that name.
    const made = (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isPropertyDeclaration(node) || ts.isGetAccessor(node) || ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isEnumDeclaration(node) || ts.isClassDeclaration(node)) && node.name && ts.isIdentifier(node.name) ? node.name : ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && ts.isSourceFile(node.parent.parent.parent) ? node.name : null
    if (made !== null && made.text.length > 2) {
      const one = names.get(made.text), holder = node.parent
      const known = ts.isClassDeclaration(holder) && holder.heritageClauses !== undefined
      const mine = ts.isVariableDeclaration(node) ? node.parent.parent : node
      const others = one.set + one.read + one.text + one.made - 1
      if (!test && !known && !ts.isModuleBlock(holder) && !ts.isObjectLiteralExpression(holder) && !(exported(mine) && isEntry(file)) && !node.modifiers?.some(({ kind }) => kind === K.DefaultKeyword || kind === K.OverrideKeyword)) {
        if (others === 0) { if (saidElsewhere(made.text) || taken(node)) { /* a name somebody else goes by */ } else if (kit) kitParts += 1; else if (exported(mine) && published(file)) outside += 1; else say('never-named', mine, one.handed > 0 ? `${made.text}, only handed on` : made.text) }
        else if (!forTests.test(file) && !/^_*(?:reset|clear|flush)/iu.test(made.text) && (exported(mine) || ts.isMethodDeclaration(node)) && ![...one.product].some((other) => other !== file) && [...one.files].filter((other) => TEST.test(other)).length === 1 && one.files.size > one.product.size && one.read + one.set - [...one.files].filter((other) => TEST.test(other)).length <= 0 + inFile(source, made.text) && inFile(source, made.text) === 1 && !saidElsewhere(made.text)) say('only-tests', mine, made.text)
      }
    }
    if (!test && ts.isPropertySignature(node) && ts.isIdentifier(node.name) && node.name.text.length > 2 && ours(node) && !/_|^[A-Z$]/u.test(node.name.text)) {
      const one = names.get(node.name.text)
      if (!saidElsewhere(node.name.text)) {
        if (node.questionToken && one.set === 0 && one.text === 0) say('never-given', node, node.name.text)
        else if (one.read === 0 && one.text === 0) say('never-read', node, node.name.text)
      }
    }
    if (ts.isBinaryExpression(node) && [K.QuestionQuestionToken, K.BarBarToken, K.AmpersandAmpersandToken].includes(node.operatorToken.kind)) {
      const same = (a, b) => a.getText(source).replaceAll(/\s+/gu, ' ') === b.getText(source).replaceAll(/\s+/gu, ' ')
      const left = ts.isBinaryExpression(node.left) && node.left.operatorToken.kind === node.operatorToken.kind ? node.left.right : node.left
      if (same(left, node.right) && !/\(/u.test(node.right.getText(source))) say('twice-over', node, node.getText(source).replaceAll(/\s+/gu, ' ').slice(0, 90))
    }
    if (ts.isBlock(node)) {
      const [a, b] = node.statements.slice(-2)
      if (a && b && ts.isVariableStatement(a) && ts.isReturnStatement(b) && b.expression && ts.isIdentifier(b.expression) && a.declarationList.declarations.length === 1 && ts.isIdentifier(a.declarationList.declarations[0].name) && !a.declarationList.declarations[0].type && a.declarationList.declarations[0].name.text === b.expression.text && a.declarationList.declarations[0].initializer && at(a.getEnd()) === at(a.getStart(source))) add('twice-over', file, at(a.getStart(source)), at(b.getEnd()), `${b.expression.text} is made only to be returned`)
    }
    if (ts.isCatchClause(node) && node.block.statements.length === 0 && !/\/[/*]/u.test(node.block.getFullText(source))) say('swallowed', node, 'an empty catch, and no word why')
    if (!test && ts.isAsExpression(node) && (node.type.kind === K.AnyKeyword || (ts.isAsExpression(node.expression) && node.expression.type.kind === K.UnknownKeyword))) say('forced-type', node, node.getText(source).replaceAll(/\s+/gu, ' ').slice(0, 90))
    ts.forEachChild(node, (child) => visit(child, depth + 1))
  }
  visit(source, 0)

  /* the comments, joined where several lines are one */
  const blocks = []
  const seen = new Set(), collect = (position, trailing) => { for (const { pos, end, kind } of (trailing ? ts.getTrailingCommentRanges(text, position) : ts.getLeadingCommentRanges(text, position)) ?? []) { if (seen.has(pos)) continue; seen.add(pos); const last = blocks.at(-1), start = at(pos); if (kind === K.SingleLineCommentTrivia && last && last.single && last.to === start - 1 && !trailing && !last.trailing) { last.to = start; last.end = end; last.said += ` ${text.slice(pos + 2, end)}` } else blocks.push({ pos, end, from: start, to: at(end), single: kind === K.SingleLineCommentTrivia, trailing, said: text.slice(pos, end).replaceAll(/^\/\*+|\*+\/$|^\/\/+/gu, '').replaceAll(/^\s*\*/gmu, ' ') }) } }
  const comments = (node) => { collect(node.getFullStart(), false); collect(node.getEnd(), true); ts.forEachChild(node, comments); if (node.kind === K.CloseBraceToken || ts.isBlock(node)) for (const child of node.getChildren(source)) if (child.kind === K.CloseBraceToken) collect(child.getFullStart(), false) }
  comments(source)
  collect(source.endOfFileToken.getFullStart(), false)
  blocks.sort((a, b) => a.pos - b.pos)
  blocks.forEach((block, index) => {
    const said = block.said.replaceAll(/\s+/gu, ' ').trim(), long = block.to - block.from + 1
    if (/@ts-(?:ignore|expect-error|nocheck)\s*$/u.test(said)) add('forced-type', file, block.from, block.to, said)
    if (/^(?:eslint|@ts|prettier|istanbul|v8|c8|#|\/|!|@license|@preserve|biome|oxlint|webpack|@vite|@jsx)/u.test(said) || said === '' || (index === 0 && /licen[cs]e|copyright/iu.test(said))) return
    const past = (said.match(PAST) ?? []).length
    if (long >= 8 && past >= 2) add('told-long', file, block.from, block.to, `${long} lines: "${said.slice(0, 90)}"`)
    else if (changed !== null && CHANGE.test(said)) add('told-change', file, block.from, block.to, `"${said.slice(0, 110)}"`)
    else if (long >= 12) add('essay', file, block.from, block.to, `${long} lines: "${said.slice(0, 90)}"`)
    if (/^\s*\/\*\*/u.test(text.slice(block.end)) && text.slice(block.pos, block.pos + 3) === '/**' && index > 0 && !/@(?:file|module|packageDocumentation|fileoverview|typedef|callback|overload)/u.test(said)) add('nobody-home', file, block.from, block.to, `"${said.slice(0, 90)}"`)
  })
}
/** How often a name is read or set in one file, without where it is made. */
function inFile(source, name) { let count = 0; const visit = (node) => { if (ts.isIdentifier(node) && node.text === name) count += 1; ts.forEachChild(node, visit) }; visit(source); return count }

/* ---- files */
/* styles: every name they make, held against the words of the code and against what other styles ask for */
if (only === null || only.has('never-worn')) {
  const sheets = [], code = new Set(), styled = new Map()
  const walk = (dir) => { for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    if (['node_modules', '.git', 'dist', 'build', 'coverage', 'vendor', 'public'].includes(entry.name) || (entry.isDirectory() && entry.name.startsWith('.')) || entry.isSymbolicLink()) continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) { walk(path); continue }
    if (!/\.(?:css|scss|less|[cm]?[jt]sx?|vue|svelte|astro|html|mdx|php|erb|py|go|liquid)$/u.test(entry.name) || (statSync(join(root, path)).size > 1_000_000)) continue
    const text = readFileSync(join(root, path), 'utf8')
    if (!/\.(?:css|scss|less)$/u.test(entry.name)) { for (const [word] of text.matchAll(/-{0,2}[A-Za-z_][\w-]*/gu)) code.add(word); continue }
    // Comments out, and every line on its place.
    const bare = text.replaceAll(/\/\*[\s\S]*?\*\//gu, (one) => one.replaceAll(/[^\n]/gu, ' '))
    sheets.push([path, bare])
    // What a style asks for: everything but the place where a name is made.
    for (const [word] of bare.replaceAll(/@keyframes\s+[\w-]+|@utility\s+[\w-]+|--[\w-]+(?=\s*:)|\.[A-Za-z][\w-]*(?=[^;{}]*\{)|\[data-[\w-]+/gu, ' ').matchAll(/-{0,2}[A-Za-z_][\w-]*/gu)) styled.set(word, (styled.get(word) ?? 0) + 1)
  } }
  walk('.')
  const heads = pieces.map(([head]) => head.split(/\s/u).at(-1)).filter((head) => head.length > 2 && /-$/u.test(head))
  const asked = (word) => code.has(word) || styled.has(word) || heads.some((head) => word.startsWith(head))
  /** Set by the browser or by a library on elements it draws itself. */
  const FOREIGN = /^data-(?:state|side|align|orientation|disabled|highlighted|selected|active|focus|hover|open|closed|checked|placeholder|slot|theme|motion|swipe|radix|headlessui|rac|sonner|vaul|cmdk|lenis)/u
  const seen = new Map()
  for (const [path, text] of sheets) for (const match of text.matchAll(/^[ \t]*(?:@utility[ \t]+([\w-]+)|@keyframes[ \t]+([\w-]+)|(--[\w-]+)[ \t]*:)|\.([A-Za-z][\w-]*)(?=[^;{}]*\{)|\[(data-[\w-]+)/gmu)) {
    const [, utility, frames, token, worn, attribute] = match, name = utility ?? frames ?? token ?? worn ?? attribute
    if (/^--.+--|^--tw-/u.test(name)) continue
    // Tailwind makes classes from its theme names, so a theme name is worn under another one: `--text-lg` as `text-lg`.
    const part = token === undefined ? undefined : /^--(?:color|text|font|shadow|radius|animate|spacing|breakpoint|ease|leading|tracking|blur|container|inset-shadow|drop-shadow)-(.+)$/u.exec(name)?.[1]
    const used = attribute !== undefined ? FOREIGN.test(name) || code.has(name) || code.has(name.slice(5).replaceAll(/-(\w)/gu, (_, letter) => letter.toUpperCase()))
      : asked(name) || (part !== undefined && [...code, ...styled.keys()].some((word) => !word.startsWith('--') && (word.endsWith(`-${part}`) || word === part)))
    if (used) continue
    if (seen.has(name)) { seen.get(name).push(`${path}:${text.slice(0, match.index).split('\n').length}`); continue }
    const line = text.slice(0, match.index).split('\n').length + (/^\s*\n/u.test(match[0]) ? 1 : 0), rest = text.slice(match.index)
    seen.set(name, [])
    add('never-worn', path, line, token !== undefined ? line : line + Math.min(60, Math.max(0, rest.slice(0, rest.search(/\}/u) + 1).split('\n').length - 1)), name)
  }
  for (const one of found) if (one.kind === 'never-worn' && seen.get(one.what)?.length > 0) one.what += `, also ${seen.get(one.what).slice(0, 3).join(', ')}`
}

const listed = spawnSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8', maxBuffer: 1 << 28 })
const LEFT = /(?:^|\/)(?:(?:PLAN|TODO|NOTES?|SUMMARY|HANDOFF|PROGRESS|STATUS|TASKS?|CHECKLIST|ANALYSIS|INVESTIGATION|FINDINGS|IMPLEMENTATION[_-]?\w*|MIGRATION[_-]?(?:PLAN|NOTES|SUMMARY)|REFACTOR\w*[_-]?(?:PLAN|SUMMARY|NOTES)|\w+[_-](?:SUMMARY|REPORT|PLAN|COMPLETE|AUDIT))\.(?:md|txt)|[^/]+\.(?:bak|orig|rej|old|tmp|swp)|[^/]+[._-](?:old|backup|bak|final)\.(?:[cm]?[jt]sx?|css|py|json)|\.(?:cursor|serena|aider|codegraph|windsurf)[^/]*(?:\/.*)?)$/u
for (const file of (listed.status === 0 ? listed.stdout : '').split('\0').filter(Boolean)) if (LEFT.test(file)) add('left-behind', file, 1, 1, file.split('/').at(-1))

const lines = (list) => list.reduce((sum, { line, end }) => sum + end - line + 1, 0)
if (args.json) console.log(JSON.stringify({ files: code.files.size, found }, null, 1))
else {
  console.log(`${code.files.size} files${changed === null ? '' : `, only the lines written since ${args.diff}`}: ${found.length} places, about ${lines(found.filter(({ kind }) => kind !== 'left-behind'))} lines.${notRead(code)} Candidates, not verdicts.\n`)
  for (const [kind, [title, why]] of Object.entries(KINDS)) {
    const hits = found.filter((one) => one.kind === kind).sort((a, b) => (b.end - b.line) - (a.end - a.line))
    if (hits.length === 0) continue
    console.log(`## ${title} (${kind}): ${hits.length}, ${lines(hits)} lines\n${why}\n${hits.slice(0, top).map(({ file, line, end, what }) => `- ${file}:${line}${end > line ? `-${end}` : ''} ${what}`).join('\n')}${hits.length > top ? `\n- and ${hits.length - top} more (--top, --json)` : ''}\n`)
  }
  if (kitParts > 0) console.log(`${kitParts} unused parts of a copied component kit are left out: they come back with the next copy.\n`)
  if (outside > 0) console.log(`${outside} exported names of packages that others can install are used nowhere here and are left out: ask whether anybody outside has them.\n`)
  if (found.length === 0) console.log('None of the kinds this looks for. It cannot see a rule told twice in other words, a layer nobody needs, or a test that proves nothing: read for those.')
}
