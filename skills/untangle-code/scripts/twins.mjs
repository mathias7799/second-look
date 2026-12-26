#!/usr/bin/env node
/* The same thing written more than once: functions with the same body, and data shapes declared in several places.
 *   node twins.mjs [--root <project>] [--least <size>] [--tests] [--diff <git ref>] [--json]
 * Functions are compared by structure, so other names or strings do not hide a copy, and by their words, so a copy that was
 * changed later shows with what differs. Those are ranked by how likely the difference is a slip: what git says happened to
 * each copy since (a mend that reached one only), and what kind of line differs (a check, a number, an await, or only names).
 * --diff names only what a file changed since <git ref> has part in: did this branch
 * write something that was there already? Shapes are compared by their
 * properties, over interfaces, types and schemas (zod, valibot, yup, typebox: whatever is called with an object of fields). */
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { notRead, partsOf, readCode } from './code.mjs'
import { changedSince, parseArgs, projectTypeScript } from './shared.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['json', 'tests'], values: ['root', 'least', 'top', 'diff'] })
const root = resolve(args.root ?? '.'), top = Number(args.top ?? 15)
/** Smaller than this many syntax nodes and two functions are alike because there is one way to write them. */
const LEAST = Number(args.least ?? 45)
const ts = projectTypeScript(root)
const code = readCode(root, { tests: args.tests })
const partOf = partsOf(code)

const functions = [], shapes = []
const kindName = (node) => (ts.isIdentifier(node) ? 'i' : ts.isStringLiteralLike(node) || ts.isNumericLiteral(node) ? 'l' : String(node.kind))
function look(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, /x$/u.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const at = (node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
  const nameOf = (node) => node.name?.getText(source) ?? (ts.isVariableDeclaration(node.parent) || ts.isPropertyAssignment(node.parent) ? node.parent.name.getText(source) : ts.isCallExpression(node.parent) && ts.isVariableDeclaration(node.parent.parent) ? node.parent.parent.name.getText(source) : null)
  const field = (name) => name.replaceAll(/['"]/gu, '')
  const addShape = (node, name, how, props) => { const list = [...new Set(props)]; if (list.length >= 4 && name !== null) shapes.push({ file, line: at(node), name, how, props: list.sort() }) }
  const visit = (node, inside) => {
    if (ts.isFunctionLike(node) && node.body !== undefined) {
      // Names are kept as "the first name, the second name", so a copy with other names is the same and one with them swapped is not.
      const names = new Map(), out = [], called = [], words = [], values = [], texts = []
      const walk = (one) => {
        if (one.kind >= ts.SyntaxKind.FirstToken && one.kind <= ts.SyntaxKind.LastToken) words.push(ts.isIdentifier(one) || ts.isStringLiteralLike(one) || ts.isNumericLiteral(one) ? one.text : `#${one.kind}`)
        else words.push(`#${one.kind}`)
        if (ts.isNumericLiteral(one) || one.kind === ts.SyntaxKind.TrueKeyword || one.kind === ts.SyntaxKind.FalseKeyword) values.push(one.getText(source))
        if (ts.isStringLiteralLike(one) || ts.isTemplateHead(one) || ts.isTemplateMiddleOrTemplateTail(one)) texts.push(one.text)
        if (ts.isIdentifier(one)) { if (!names.has(one.text)) names.set(one.text, names.size); out.push(`i${names.get(one.text)}`); return }
        out.push(kindName(one))
        if (ts.isPropertyAccessExpression(one)) called.push(one.name.text)
        else if (ts.isCallExpression(one) && ts.isIdentifier(one.expression)) called.push(one.expression.text)
        ts.forEachChild(one, walk)
      }
      // `(a) => a + 1` and `{ return a + 1 }` are one thing written two ways.
      const only = ts.isBlock(node.body) && node.body.statements.length === 1 && ts.isReturnStatement(node.body.statements[0]) ? node.body.statements[0].expression : undefined
      walk(only ?? node.body)
      const name = nameOf(node)
      // On a branch the small ones count too, when even their texts are the same: did we write what was there already?
      const small = out.length < LEAST
      if (small ? args.diff !== undefined && args.least === undefined && out.length >= 8 && name !== null && !inside : name !== null || !inside) functions.push({ file, line: at(node), end: source.getLineAndCharacterOfPosition(node.getEnd()).line + 1, name: name ?? '(no name)', size: out.length, lines: node.body.getText(source).split('\n').length, key: small ? `small ${out.join(' ')} ${JSON.stringify(texts)} ${values.join(' ')}` : out.join(' '), called: called.join(' '), values: values.join(' '), words, body: node.body.getText(source) })
      inside = true
    }
    if (ts.isInterfaceDeclaration(node)) addShape(node, node.name.text, 'interface', node.members.filter(ts.isPropertySignature).map((one) => field(one.name.getText(source))))
    else if (ts.isTypeAliasDeclaration(node) && ts.isTypeLiteralNode(node.type)) addShape(node, node.name.text, 'type', node.type.members.filter(ts.isPropertySignature).map((one) => field(one.name.getText(source))))
    else if (ts.isCallExpression(node) && node.arguments[0] !== undefined && ts.isObjectLiteralExpression(node.arguments[0]) && /(?:^|\.)(?:object|strictObject|looseObject|Object|shape|pgTable|mysqlTable|sqliteTable)$/u.test(node.expression.getText(source))) {
      let holder = node.parent
      while (holder && !ts.isVariableDeclaration(holder) && !ts.isPropertyAssignment(holder) && !ts.isStatement(holder)) holder = holder.parent
      addShape(node, holder && (ts.isVariableDeclaration(holder) || ts.isPropertyAssignment(holder)) ? holder.name.getText(source) : null, 'schema', node.arguments[0].properties.filter((one) => one.name !== undefined).map((one) => field(one.name.getText(source))))
    }
    ts.forEachChild(node, (child) => visit(child, inside))
  }
  visit(source, false)
}
for (const [file, text] of code.files) look(file, text)

const byKey = new Map()
for (const fn of functions) byKey.set(fn.key, [...(byKey.get(fn.key) ?? []), fn])
const same = [...byKey.values()].filter((list) => list.length > 1).map((list) => ({
  // What they call is the same as well: then it is a copy. Otherwise only the build is the same, which may be chance.
  exact: list.every(({ called }) => called === list[0].called), valued: new Set(list.map(({ values }) => values)).size, lines: list[0].lines, size: list[0].size, parts: new Set(list.map(({ file }) => partOf(file))).size,
  places: list.map(({ file, line, name }) => ({ file, line, name })),
})).filter(({ exact, size }) => exact || size >= LEAST * 2)
  // A copy inside a copy is told once.
  .filter((one, _, all) => !all.some((other) => other !== one && other.size > one.size && one.places.every((p) => other.places.some((q) => q.file === p.file && p.line >= q.line && p.line <= q.line + other.lines))))
  .sort((a, b) => Number(b.exact) - Number(a.exact) || (b.places.length - 1) * b.size - (a.places.length - 1) * a.size)

/* ---- nearly a copy: most of the words in the same order, and then somewhere not */
const RUN = 4
/** One for each lot of exact copies: what differs from one of them differs from all. */
const singles = [...byKey.values()].flatMap((list) => { const calls = new Map(), told = (fn) => `${fn.called}\u0001${fn.values}`; for (const fn of list) if (!calls.has(told(fn))) calls.set(told(fn), { ...fn, more: list.filter((other) => told(other) === told(fn)).length - 1 }); return [...calls.values()] })
const named = new Map()
for (const { name } of singles) named.set(name, (named.get(name) ?? 0) + 1)
/** `handleSubmit` and `main` are what anybody calls such a thing: the same name says nothing then. */
const telling = (name) => name !== '(no name)' && named.get(name) <= 4 && !/^(?:handle\w*|on[A-Z]\w*|main|run|render|setup|init|start|stop|get|set|load|save|submit|default|mutationFn|queryFn|beforeLoad|loader|action)$/u.test(name)
const runs = singles.map(({ words }) => { const set = new Set(); for (let i = 0; i + RUN <= words.length; i += 1) set.add(words.slice(i, i + RUN).join('\u0001')); return set })
const holds = new Map()
runs.forEach((set, i) => { for (const run of set) { const list = holds.get(run); if (list === undefined) holds.set(run, [i]); else list.push(i) } })
const near = []
runs.forEach((set, i) => {
  const count = new Map()
  // A run of words that thirty functions have is how the language is written.
  for (const run of set) { const list = holds.get(run); if (list.length <= 30) for (const j of list) if (j > i) count.set(j, (count.get(j) ?? 0) + 1) }
  for (const [j, hits] of count) {
    const [a, b] = [singles[i], singles[j]]
    // Built the same and calling the same, with another number in it: the copy nobody sees as changed.
    const valued = a.key === b.key && a.called === b.called && a.values !== b.values
    if ((a.key === b.key && !valued) || hits < Math.min(set.size, runs[j].size) * 0.4) continue
    let both = 0
    for (const run of set) if (runs[j].has(run)) both += 1
    const share = both / (set.size + runs[j].size - both)
    // Under the same telling name less is needed: somebody meant them to be one.
    const meant = a.name === b.name && telling(a.name)
    if (!valued && share < (meant ? 0.5 : 0.75)) continue
    // One that holds the other is no copy of it.
    if (a.file === b.file && ((a.line <= b.line && b.line < a.line + a.lines) || (b.line <= a.line && a.line < b.line + b.lines))) continue
    if (!valued && a.file === b.file && a.name !== b.name && share < 0.85) continue
    const [x, y] = [a, b].map(({ body }) => body.split('\n').map((row) => row.trim()).filter((row) => row !== ''))
    near.push({ share, meant, lines: Math.max(a.lines, b.lines), parts: partOf(a.file) === partOf(b.file) ? 1 : 2, a: { file: a.file, line: a.line, end: a.end, name: a.name, more: a.more, only: x.filter((row) => !y.includes(row)) }, b: { file: b.file, line: b.line, end: b.end, name: b.name, more: b.more, only: y.filter((row) => !x.includes(row)) } })
  }
})
/* ---- built alike under other names, and then changed: only the bones are compared, so more of them must agree */
const LONG = 9
const bones = singles.map(({ words, key }) => { const list = key.split(' ').map((one) => (one.startsWith('i') ? 'i' : one)); const set = new Set(); if (list.length >= 70 && words.length > 0) for (let i = 0; i + LONG <= list.length; i += 1) set.add(list.slice(i, i + LONG).join(' ')); return set })
const boned = new Map()
bones.forEach((set, i) => { for (const run of set) { const list = boned.get(run); if (list === undefined) boned.set(run, [i]); else list.push(i) } })
const renamed = []
bones.forEach((set, i) => {
  const count = new Map()
  // What is built in few places only can tell two of them apart from chance.
  for (const run of set) { const list = boned.get(run); if (list.length <= 6) for (const j of list) if (j > i) count.set(j, (count.get(j) ?? 0) + 1) }
  for (const [j, hits] of count) {
    const [a, b] = [singles[i], singles[j]]
    if (a.key === b.key || a.file === b.file || hits < 12 || near.some((one) => one.a.file === a.file && one.a.line === a.line && one.b.file === b.file && one.b.line === b.line)) continue
    let both = 0
    for (const run of set) if (bones[j].has(run)) both += 1
    const share = both / (set.size + bones[j].size - both)
    if (share >= 0.5) renamed.push({ share, parts: partOf(a.file) === partOf(b.file) ? 1 : 2, a: { file: a.file, line: a.line, name: a.name }, b: { file: b.file, line: b.line, name: b.name } })
  }
})
// Six dialogs built alike are one finding and not fifteen pairs.
const families = []
for (const pair of renamed.sort((p, q) => q.share - p.share)) {
  const at = (one) => `${one.file}:${one.line}`, [x, y] = [pair.a, pair.b].map((one) => families.find(({ members }) => members.some((other) => at(other) === at(one))))
  if (x === undefined && y === undefined) { families.push({ members: [pair.a, pair.b], share: pair.share }); continue }
  const home = x ?? y
  home.share = Math.min(home.share, pair.share)
  if (x !== undefined && y !== undefined && x !== y) { x.members.push(...y.members); x.share = Math.min(x.share, y.share); families.splice(families.indexOf(y), 1) } else for (const one of [pair.a, pair.b]) if (!home.members.some((other) => at(other) === at(one))) home.members.push(one)
}
for (const family of families) family.parts = new Set(family.members.map(({ file }) => partOf(file))).size
// Far apart is where nobody knew of the other.
families.sort((p, q) => Number(q.parts > 1) - Number(p.parts > 1) || q.share - p.share)

/** Field names nearly every shape has say nothing. */
const often = new Map()
for (const { props } of shapes) for (const prop of props) often.set(prop, (often.get(prop) ?? 0) + 1)
const weight = (prop) => 1 / Math.log2(1 + often.get(prop))
const heavy = (list) => list.reduce((sum, prop) => sum + weight(prop), 0)
const alike = []
const byProp = new Map()
shapes.forEach((shape, i) => shape.props.forEach((prop) => byProp.set(prop, [...(byProp.get(prop) ?? []), i])))
shapes.forEach((a, i) => {
  const near = new Map()
  for (const prop of a.props) for (const j of byProp.get(prop)) if (j > i) near.set(j, (near.get(j) ?? 0) + 1)
  for (const [j, count] of near) {
    const b = shapes[j]
    if (count < 4 || (a.file === b.file && a.name === b.name)) continue
    const shared = a.props.filter((prop) => b.props.includes(prop)), all = [...new Set([...a.props, ...b.props])]
    const share = heavy(shared) / heavy(all)
    if (share >= 0.75) alike.push({ i, j, share })
  }
})
// Those alike are put together, so five copies are one finding.
const boss = new Map(shapes.map((_, i) => [i, i]))
const head = (i) => { let at = i; while (boss.get(at) !== at) at = boss.get(at); return at }
for (const { i, j } of alike) boss.set(head(j), head(i))
const sets = new Map()
for (const { i, j } of alike) for (const one of [i, j]) sets.set(head(one), (sets.get(head(one)) ?? new Set()).add(one))
const declared = [...sets.values()].map((set) => {
  const list = [...set].map((i) => shapes[i])
  const every = list[0].props.filter((prop) => list.every(({ props }) => props.includes(prop)))
  // A field all have but one, or that one of two by the same name lacks, is the likeliest slip.
  // What a store adds by itself is missing on the way in, and rightly so.
  const odd = [...new Set(list.flatMap(({ props }) => props))].filter((prop) => !/^(?:id|_id|uuid|created_?(?:at|by)|updated_?(?:at|by)|deleted_?at|version)$/iu.test(prop)).flatMap((prop) => { const without = list.filter(({ props }) => !props.includes(prop)); // An update asks for less than a create, and is meant to.
    return without.length === 1 && !/update|patch|edit|partial/iu.test(without[0].name) && (list.length > 2 || list[0].name === list[1].name) ? [{ prop, ...without[0] }] : [] }).map(({ prop, file, line, name }) => ({ prop, file, line, name }))
  return { odd, places: list.map(({ file, line, name, how, props }) => ({ file, line, name, how, only: props.filter((prop) => !every.includes(prop)) })), fields: every, parts: new Set(list.map(({ file }) => partOf(file))).size, files: new Set(list.map(({ file }) => file)).size }
}).filter(({ files }) => files > 1).sort((a, b) => Number(b.odd.length > 0) - Number(a.odd.length > 0) || b.parts - a.parts || b.places.length * b.fields.length - a.places.length * a.fields.length)

const changed = changedSince(root, args.diff)
if (changed !== null) {
  const keep = (list, filesOf) => list.splice(0, list.length, ...list.filter((one) => filesOf(one).some((file) => changed.has(file))))
  keep(same, ({ places }) => places.map(({ file }) => file)); keep(near, ({ a, b }) => [a.file, b.file]); keep(families, ({ members }) => members.map(({ file }) => file)); keep(declared, ({ places }) => places.map(({ file }) => file))
}
/* ---- which of them is likely a slip: what happened to each copy since, and what kind of line differs.
 * Of copies that came to differ, about a quarter did so by mistake (arXiv 1701.05472); this puts those first, and proves nothing. */
const git = (...words) => { const r = spawnSync('git', ['-C', root, '-c', 'core.quotepath=off', ...words], { encoding: 'utf8', maxBuffer: 1 << 28 }); return r.status === 0 ? r.stdout : null }
const MEND = /^(?:fix|hotfix|bugfix|revert)\b|\b(?:fix(?:es|ed)?|bug|regression|broken|crash|revert)\b/iu
/** Every commit: when, what it said, whether it swept over the whole project; and how often each file changed this last year. */
const past = new Map(), heat = new Map(), now = Date.now() / 1000
for (const block of (git('log', '--no-merges', '--relative', '--name-only', '--format=%x00%H%x01%ct%x01%s') ?? '').split('\0').slice(1)) {
  const [head, ...rest] = block.split('\n'), [sha, time, subject] = head.split('\u0001'), touched = rest.filter(Boolean)
  past.set(sha, { sha, time: Number(time), subject, wide: touched.length > 30, mend: MEND.test(subject) })
  if (Number(time) > now - 365 * 86400) for (const file of touched) heat.set(file, (heat.get(file) ?? 0) + 1)
}
const blamed = new Map()
let capped = false
/** Who wrote each line of a function, and when. Null without history, or for a file git does not know. */
function blame({ file, line, end }) {
  const key = `${file}:${line}`
  if (blamed.has(key)) return blamed.get(key)
  // Enough to put the likeliest first; a very long list would otherwise wait on git for minutes.
  if (blamed.size >= 200) { capped = true; return null }
  const out = past.size === 0 ? null : git('blame', '--porcelain', '-w', '-L', `${line},${end}`, '--', file)
  let rows = null
  if (out !== null) { rows = []; let sha = ''; for (const row of out.split('\n')) { const head = /^([0-9a-f]{40}) \d+ \d+/u.exec(row); if (head) sha = head[1]; else if (row.startsWith('\t')) rows.push({ text: row.trim(), ...(past.get(sha) ?? { sha, time: now, subject: 'not committed yet', wide: false, mend: false }) }) } }
  blamed.set(key, rows)
  return rows
}
const day = (time) => new Date(time * 1000).toISOString().slice(0, 10)
const short = (row) => `\`${row.length > 90 ? `${row.slice(0, 90)}...` : row}\``
const CHECK = /^(?:\}?\s*(?:else\s+)?if\s*\(|throw\b|try\s*\{|\}?\s*catch\b|\}?\s*finally\b|(?:return|continue|break)\b[^;]*;?$)|\b(?:assert|invariant|validate|sanitize|escape)\w*\(/u
const FIELD = /^(?!(?:return|break|continue|else|try|do)\b)\.{0,3}[\w$'"-]+\??(?::\s.*)?,?$/u
const forms = [
  // One field given two ways: the name before the colon is the same.
  ['field', (row) => /^([\w$'"-]+)\s*:\s/u.exec(row)?.[1] ?? row],
  ['await', (row) => row.replaceAll(/\bawait\s+/gu, '')],
  ['number', (row) => row.replaceAll(/\b(?:Number\.NaN|NaN|Infinity|true|false|null|undefined|\d[\d_]*(?:\.\d+)?)\b/gu, '0')],
  ['compare', (row) => row.replaceAll(/[<>]=?|[!=]==?/gu, '~')],
  ['names', (row) => row.replaceAll(/(["'`])(?:\\.|(?!\1).)*\1/gu, '""').replaceAll(/[A-Za-z_$][\w$]*/gu, 'n')],
]
function judge(pair) {
  const { a, b } = pair, why = []
  let score = 0
  const add = (points, text) => { score += points; why.push({ points, text }) }
  // Lines that are one line told two ways, and how they were told apart.
  const left = [...a.only], right = [...b.only], twins = { field: [], await: [], number: [], compare: [], names: [] }
  for (const [kind, form] of forms) for (let i = left.length - 1; i >= 0; i -= 1) {
    // Two fields are two fields, however alike they are written.
    const j = kind === 'names' && FIELD.test(left[i]) ? -1 : right.findIndex((row) => form(row) === form(left[i]))
    // A field that differs in names only is told with the names.
    if (j >= 0) { twins[kind === 'field' && forms[4][1](left[i]) === forms[4][1](right[j]) ? 'names' : kind].push([left[i], right[j]]); left.splice(i, 1); right.splice(j, 1) }
  }
  for (const [x, y] of twins.field.slice(0, 1)) add(3, `one field, filled two ways: ${short(x)} / ${short(y)}`)
  for (const [x, y] of twins.await.slice(0, 1)) add(4, `one waits for what the other does not: ${short(x)} / ${short(y)}`)
  for (const [x, y] of twins.number.slice(0, 1)) add(3, `one line, two values: ${short(x)} / ${short(y)}`)
  for (const [x, y] of twins.compare.slice(0, 1)) add(3, `one line, two comparisons: ${short(x)} / ${short(y)}`)
  // All of one is in the other, and that one does a thing more: saves, refreshes, tells somebody.
  const step = [left, right].map((rows) => rows.filter((row) => /^(?:await\s+|void\s+)?[\w$.?]+\(.*\)?;?$/u.test(row) && !CHECK.test(row)))
  if (step[0].length > 0 !== step[1].length > 0 && (left.length === 0 || right.length === 0)) { const at = step[0].length > 0 ? 0 : 1; add(3, `${[a, b][at].name} (${[a, b][at].file}:${[a, b][at].line}) takes a step the other leaves out: ${short(step[at][0])}`) }
  const checks = [left, right].map((rows) => rows.filter((row) => CHECK.test(row)))
  const fields = [left, right].map((rows) => rows.length > 0 && rows.every((row) => FIELD.test(row)))
  const who = [a, b].map((one) => `${one.name} (${one.file}:${one.line})`)
  if (checks[0].length > 0 !== checks[1].length > 0) { const at = checks[0].length > 0 ? 0 : 1; add(3, `${who[at]} has a check the other lacks: ${short(checks[at][0])}`) }
  else if (checks[0].length > 0) add(1, 'both check, and not the same thing')
  const named = (rows) => rows.slice(0, 4).map((row) => row.split(/[:,]/u)[0]).join(', ')
  if (fields[0] !== fields[1] && (left.length === 0 || right.length === 0)) { const at = fields[0] ? 0 : 1; add(2, `${who[at]} carries what the other drops: ${named([left, right][at])}`) }
  else if (fields[0] && fields[1]) add(2, `each carries what the other drops: ${named(left)} / ${named(right)}`)
  if (left.length + right.length === 0 && twins.field.length + twins.await.length + twins.number.length + twins.compare.length === 0 && twins.names.length > 0) add(-3, 'only names and texts differ: likely one thing for two uses')
  // What git saw happen to each since both were there.
  const [ra, rb] = [blame(a), blame(b)]
  if (ra !== null && rb !== null && ra.length > 0 && rb.length > 0) {
    const born = [ra, rb].map((rows) => Math.min(...rows.map(({ time }) => time))), both = Math.max(...born)
    const since = [[ra, rb, a], [rb, ra, b]].map(([mine, theirs, one]) => { const other = new Set(theirs.map(({ sha }) => sha)), seen = new Map()
      const first = mine.reduce((p, q) => (q.time < p.time ? q : p)).sha
      for (const row of mine) if (row.time >= both && row.sha !== first && !row.wide && !other.has(row.sha) && one.only.includes(row.text)) seen.set(row.sha, row)
      return [...seen.values()].sort((p, q) => Number(q.mend) - Number(p.mend) || q.time - p.time) })
    const last = [ra, rb].map((rows) => Math.max(...rows.map(({ time }) => time)))
    const say = ({ subject, sha, time }) => `"${subject.slice(0, 70)}" (${sha.slice(0, 7)}, ${day(time)})`
    for (const at of [0, 1]) {
      const [mine, theirs] = [since[at], since[1 - at]]
      if (mine.length === 0 || theirs.length > 0) continue
      if (mine[0].mend) add(5, `MENDED IN ONE ONLY: ${who[at]} by ${say(mine[0])}; the other was last touched ${day(last[1 - at])}`)
      else add(2, `changed in one only since both were there: ${who[at]} by ${say(mine[0])}`)
    }
    if (since[0].length > 0 && since[1].length > 0) add(since.flat().some(({ mend }) => mend) ? 2 : 1, `both were changed since, each alone: ${say(since[0][0])} and ${say(since[1][0])}`)
    if (since[0].length + since[1].length === 0) add(0, born[0] === born[1] ? `written together ${day(both)} and differing from the first day` : `differing since the later one was written, ${day(both)}`)
    pair.history = true
  } else pair.history = false
  if (pair.meant) add(2, 'the same name: somebody meant them to be one')
  if (a.more > 0 !== b.more > 0) add(2, `${who[a.more > 0 ? 1 : 0]} is the odd one beside ${Math.max(a.more, b.more) + 1} that agree`)
  const changes = Math.max(heat.get(a.file) ?? 0, heat.get(b.file) ?? 0)
  if (changes >= 5) add(1, `in a file changed ${changes} times this year`)
  // The strongest sign first.
  pair.score = score; pair.why = why.sort((p, q) => q.points - p.points).map(({ text }) => text)
}
near.forEach(judge)
near.sort((p, q) => q.score - p.score || q.share - p.share)
// Four functions in three versions are one finding and not six pairs: the pair with most signs speaks for them.
const drifted = []
for (const pair of near) {
  const at = (one) => `${one.file}:${one.line}`, homes = [pair.a, pair.b].map((one) => drifted.find(({ members }) => members.some((other) => at(other) === at(one))))
  const home = homes[0] ?? homes[1]
  if (home === undefined) { drifted.push({ ...pair, members: [pair.a, pair.b], pairs: 1, also: [] }); continue }
  home.pairs += 1
  // Every other pair of the family is told in a line, so no version hides behind the first two.
  const differs = [...pair.a.only, ...pair.b.only][0]
  home.also.push(`${pair.a.name} (${pair.a.file}:${pair.a.line}) and ${pair.b.name} (${pair.b.file}:${pair.b.line}): ${pair.score >= 3 ? pair.why[0] : differs === undefined ? 'the same lines in another order' : `differ in ${short(differs)}`}`)
  if (homes[0] !== undefined && homes[1] !== undefined && homes[0] !== homes[1]) { homes[0].members.push(...homes[1].members); homes[0].pairs += homes[1].pairs; homes[0].also.push(...homes[1].also); drifted.splice(drifted.indexOf(homes[1]), 1) } else for (const one of [pair.a, pair.b]) if (!home.members.some((other) => at(other) === at(one))) home.members.push(one)
}
if (args.json) console.log(JSON.stringify({ functions: same, drifted, pairs: near, renamed: families, shapes: declared }, null, 1))
else {
  const copies = same.filter(({ exact }) => exact), built = same.filter(({ exact }) => !exact)
  const line = ({ places, lines, parts, valued }) => `- ${places.length}x ${lines} lines${parts > 1 ? `, in ${parts} parts` : ''}${valued > 1 ? ', NOT WITH THE SAME NUMBERS (see nearly a copy)' : ''}: ${places.slice(0, 5).map(({ file, line: at, name }) => `${name} (${file}:${at})`).join(', ')}${places.length > 5 ? ` and ${places.length - 5} more` : ''}`
  console.log(`${code.files.size} files, ${functions.length} functions, ${shapes.length} shapes.${notRead(code)}\n\n## Copied functions: ${copies.length}\n${copies.slice(0, top).map(line).join('\n')}${copies.length > top ? `\n- and ${copies.length - top} more (--top, --json)` : ''}`)
  if (drifted.length > 0) {
    const likely = drifted.filter(({ score }) => score >= 4).length, said = (one) => (one.only.length === 0 ? 'nothing more' : one.only.slice(0, 3).map((row) => `\`${row.slice(0, 110)}\``).join(' ') + (one.only.length > 3 ? ` and ${one.only.length - 3} more lines` : ''))
    const place = (one) => `${one.name} (${one.file}:${one.line}${one.more > 0 ? ` and ${one.more} exact cop${one.more === 1 ? 'y' : 'ies'}` : ''})`
    console.log(`\n## Nearly a copy: ${drifted.length}, ${likely} with signs of a slip\nLook here first, from the top. Ranked by what git says happened to each copy and by the kind of line that differs: signs, not proof.${near.some(({ history }) => history) ? '' : ' No git history could be read here, so only the lines themselves were weighed.'}${capped ? ' History was read for the first 100 pairs only; the others were weighed by their lines.' : ''}\n${drifted.slice(0, top).map((pair, i) => `${i + 1}. ${Math.round(pair.share * 100)}% alike${pair.parts > 1 ? ', in 2 parts' : ''}${pair.score < 0 ? ', likely meant' : ''}${pair.members.length > 2 ? `; ${pair.members.length} versions, the two with most signs first` : ''}\n${pair.why.map((text) => `   why: ${text}`).join('\n')}${pair.why.length > 0 ? '\n' : ''}${pair.also.slice(0, 4).map((text) => `   also: ${text}\n`).join('')}${pair.also.length > 4 ? `   also: ${pair.also.length - 4} more pairs among these (--json)\n` : ''}   - ${place(pair.a)} has ${said(pair.a)}\n   - ${place(pair.b)} has ${said(pair.b)}`).join('\n')}${drifted.length > top ? `\n- and ${drifted.length - top} more (--top, --json)` : ''}`)
  }
  if (families.length > 0) console.log(`\n## Alike under other names: ${families.length}\nThe same steps in other words. Read both: one rule told twice, or chance.\n${families.slice(0, top).map(({ members, share, parts }) => `- ${Math.round(share * 100)}%${members.length > 2 ? ' or more' : ''}${parts > 1 ? `, in ${parts} parts` : ''}: ${members.slice(0, 5).map(({ name, file, line: at }) => `${name} (${file}:${at})`).join(', ')}${members.length > 5 ? ` and ${members.length - 5} more` : ''}`).join('\n')}${families.length > top ? `\n- and ${families.length - top} more (--top, --json)` : ''}`)
  if (built.length > 0) console.log(`\n## Built the same, calling other things: ${built.length}\nMay be one function with an argument, or chance. Read before joining them.\n${built.slice(0, top).map(line).join('\n')}${built.length > top ? `\n- and ${built.length - top} more (--top, --json)` : ''}`)
  console.log(`\n## One shape declared in several places: ${declared.length}\nWhere the fields differ, ask which is right: that is how the two sides of a call drift apart.\n${declared.slice(0, top).map(({ places, fields, parts, odd }) => `- ${odd.length > 0 ? `ONE LACKS ${odd.slice(0, 4).map(({ prop, name, file, line: at }) => `${prop} in ${name} (${file}:${at})`).join(', ')}${odd.length > 4 ? '; ...' : ''}. ` : ''}${fields.length} fields (${fields.slice(0, 5).join(', ')}${fields.length > 5 ? ', ...' : ''})${parts > 1 ? ` in ${parts} parts` : ''}:${places.slice(0, 6).map(({ file, line: at, name, how, only }) => `\n  - ${how} ${name} (${file}:${at})${only.length > 0 ? ` has also ${only.slice(0, 5).join(', ')}${only.length > 5 ? ', ...' : ''}` : ''}`).join('')}${places.length > 6 ? `\n  - and ${places.length - 6} more` : ''}`).join('\n')}${declared.length > top ? `\n- and ${declared.length - top} more (--top, --json)` : ''}`)
}
