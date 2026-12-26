#!/usr/bin/env node
/* One thing, several names: what the interface says, and where it cannot make up its mind.
 *   node words.mjs [folder ...] [--root <project>] [--glossary words.json] [--json]
 * Reads text in markup, labels and placeholders, and language files (code, JSON, YAML). Which words mean the same is known for
 * English, Danish and German; for any other language, and for the product's own words, give a glossary: {"wanted word": ["others", "for it"]}. */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fail, parseArgs, projectTypeScript } from './shared.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['json'], values: ['root', 'glossary', 'top'] })
const root = resolve(args.root ?? '.')
const top = Number(args.top ?? 15)
/** Only where there is code to read: plain pages and language files need none. */
let reader = null
const typescript = () => (reader ??= projectTypeScript(root, args._.map((path) => resolve(root, path))))
const SKIP = new Set(['node_modules', 'dist', 'build', 'coverage', '.git', '.next', '.turbo', '.claude', 'vendor', '__snapshots__', 'generated', 'fixtures', '__tests__', 'tests', 'e2e'])
const LANGUAGE = /(?:^|[\\/])(?:locales?|i18n|messages|lang|translations|copy|strings)(?:[\\/]|\.|$)/iu
const SAID = new Set(['title', 'placeholder', 'alt', 'label', 'aria-label', 'description', 'heading', 'subtitle', 'helpText', 'help', 'hint', 'tooltip', 'message', 'confirmLabel', 'cancelLabel', 'emptyText', 'children'])

/** One line for each idea: words people use for the same thing. The glossary adds to these and comes first. */
const FAMILIES = {
  'signing in': ['log in', 'login', 'sign in', 'signin', 'log on'],
  'signing out': ['log out', 'logout', 'sign out', 'signout'],
  'signing up': ['sign up', 'signup', 'register', 'create account'],
  'taking away': ['delete', 'remove', 'erase', 'discard', 'trash'],
  'keeping a change': ['save', 'apply', 'update', 'submit', 'confirm'],
  'leaving without': ['cancel', 'dismiss', 'close', 'never mind', 'discard changes'],
  settings: ['settings', 'preferences', 'configuration', 'options'],
  people: ['user', 'member', 'teammate', 'collaborator', 'person'],
  'a group of people': ['team', 'organization', 'organisation', 'workspace', 'company'],
  paying: ['billing', 'subscription', 'plan', 'payment', 'invoices'],
  'making one': ['create', 'add', 'new'],
  'changing one': ['edit', 'change', 'modify'],
  'e-mail': ['email', 'e-mail'],
  'at logge ind': ['log ind', 'login', 'log på'],
  'at slette': ['slet', 'fjern', 'ryd'],
  'at gemme': ['gem', 'lagr', 'bekræft'],
  'at rette': ['rediger', 'ret', 'ændr'], // "ret" is also a noun, so it counts only as the first word of a label: see STARTS.
  'at oprette': ['opret', 'tilføj', 'lav'],
  'at gå uden': ['annuller', 'fortryd', 'afbryd', 'luk'],
  mennesker: ['bruger', 'medarbejder', 'medlem', 'ansat', 'kollega'],
  'en gruppe mennesker': ['virksomhed', 'organisation', 'firma', 'arbejdsplads', 'hold'],
  kodeord: ['kodeord', 'adgangskode', 'password'],
  'sich anmelden': ['anmelden', 'einloggen', 'login'],
  löschen: ['löschen', 'entfernen'],
  speichern: ['speichern', 'sichern', 'übernehmen'],
  bearbeiten: ['bearbeiten', 'ändern', 'anpassen'],
  abbrechen: ['abbrechen', 'schließen', 'verwerfen'],
  einstellungen: ['einstellungen', 'konfiguration', 'optionen'],
  passwort: ['passwort', 'kennwort'],
  nutzer: ['nutzer', 'benutzer', 'anwender', 'mitglied'],
  indstillinger: ['indstillinger', 'opsætning', 'konfiguration', 'præferencer'],
}
/** Words that are orders at the start of a label and something else inside a sentence. */
const STARTS = new Set(['ret', 'ryd', 'lav', 'hold', 'luk', 'plan', 'close', 'new', 'apply'])
const glossary = args.glossary === undefined ? {} : JSON.parse(readFileSync(resolve(root, args.glossary), 'utf8'))

function* files(path) {
  const info = statSync(path, { throwIfNoEntry: false })
  if (info === undefined) return
  if (info.isFile()) return void (yield path)
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (entry.isSymbolicLink() && statSync(join(path, entry.name), { throwIfNoEntry: false })?.isFile() !== true) continue
    if (entry.isDirectory()) { if (!SKIP.has(entry.name)) yield* files(join(path, entry.name)) }
    else if (/\.(?:tsx|jsx|ts|js|json|ya?ml|html|vue|svelte|astro)$/u.test(entry.name) && !/\.(?:test|spec|stories|d|min|config)\./u.test(entry.name) && !/^(?:package|tsconfig|package-lock)/u.test(entry.name)) yield join(path, entry.name)
  }
}

const said = []
const reads = (text) => /\p{L}{2}/u.test(text) && !/^(?:https?:|[/.#@]|[\w.-]+\/)/u.test(text.trim()) && !/^[a-z0-9]+(?:[-_.:][a-z0-9]+)+$/iu.test(text.trim()) && !/[{}<>;=]|\$\{/u.test(text.replaceAll(/\{\w+\}|\{\{\s*\w+\s*\}\}/gu, ''))
const say = (text, place, kind, key = null) => {
  const clean = text.replaceAll(/\s+/gu, ' ').trim()
  if (clean !== '' && clean.length < 600 && reads(clean)) said.push({ text: clean, place, kind, key })
}
let looked = 0
for (const start of args._.length > 0 ? args._ : ['.']) for (const path of files(resolve(root, start))) {
  const text = readFileSync(path, 'utf8')
  if (text.length > 1_000_000) continue
  const file = relative(root, path)
  const language = LANGUAGE.test(file)
  looked += 1
  if (path.endsWith('.json')) {
    if (!language) continue
    const walk = (value, key = null) => (typeof value === 'string' ? say(value, file, 'text', key?.split('.').at(-1) ?? null) : value !== null && typeof value === 'object' ? Object.entries(value).forEach(([name, inner]) => walk(inner, name)) : undefined)
    try { walk(JSON.parse(text)) } catch { /* not JSON after all */ }
    continue
  }
  if (/\.ya?ml$/u.test(path)) {
    if (language) text.split('\n').forEach((row, index) => { const value = /^\s*(?:-\s+)?["']?[\w.-]+["']?\s*:\s+(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|([^#|>&*!\s][^#]*))/u.exec(row); if (value) say(value[1] ?? value[2] ?? value[3], `${file}:${index + 1}`, 'text') })
    continue
  }
  if (/\.(?:html|vue|svelte|astro)$/u.test(path)) {
    const bare = text.replaceAll(/<(script|style)\b[\s\S]*?<\/\1>/giu, (all) => all.replaceAll(/[^\n]/gu, ' '))
    for (const match of bare.matchAll(/>([^<>{}]+)</gu)) say(match[1], `${file}:${bare.slice(0, match.index).split('\n').length}`, 'text')
    for (const match of bare.matchAll(/\b(?:title|placeholder|alt|aria-label)="([^"{}]+)"/gu)) say(match[1], `${file}:${bare.slice(0, match.index).split('\n').length}`, 'label')
    continue
  }
  const ts = typescript()
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, /x$/u.test(path) ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const at = (node) => `${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`
  const visit = (node, inMarkup) => {
    if (ts.isImportDeclaration(node) || ts.isTypeNode(node)) return
    if (ts.isJsxText(node)) say(node.text, at(node), 'text')
    if (ts.isStringLiteralLike(node)) {
      const holder = node.parent
      const property = ts.isJsxAttribute(holder) ? holder.name.getText(source) : ts.isPropertyAssignment(holder) && holder.initializer === node ? holder.name.getText(source).replaceAll(/['"]/gu, '') : null
      if (property !== null ? SAID.has(property) || (language && ts.isPropertyAssignment(holder)) : inMarkup && ts.isJsxExpression(holder)) say(node.text, at(node), property === null || property === 'children' ? 'text' : 'label', ts.isPropertyAssignment(holder) ? property : null)
    }
    ts.forEachChild(node, (child) => visit(child, inMarkup || ts.isJsxElement(node) || ts.isJsxFragment(node)))
  }
  visit(source, false)
}

const words = (text) => text.match(/[\p{L}\p{N}]+(?:['’´`-][\p{L}\p{N}]+)*/gu) ?? []
/** The letters alone, so "sign-in", "Sign in" and "signin" are one. */
const bare = (word) => word.toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, '')

const forms = new Map()
const keep = (key, form, entry) => {
  const known = forms.get(key) ?? new Map()
  const seen = known.get(form) ?? { count: 0, places: [] }
  seen.count += 1
  if (seen.places.length < 3) seen.places.push(entry.place)
  known.set(form, seen)
  forms.set(key, known)
}
/** A capital for a sentence, a heading or an emphasis says nothing about the word; one inside it (HubSpot) or in an abbreviation (API) does. */
const formOf = (word) => word.split(/(['’´`-])/u).map((part) => (/^\p{Lu}?[\p{Ll}\p{N}]*$/u.test(part) || (part.length > 5 && /^\p{Lu}+$/u.test(part)) ? part.toLowerCase() : part)).join('')
/** The little words that make one word of two: "set up", "log ind". */
const PARTICLE = /^(?:in|out|up|on|off|down|over|back|ind|ud|op|ned|til|fra|an|aus|auf|ab)$/iu
const joined = new Set(said.flatMap(({ text }) => words(text).filter((word) => word.length > 4 || /['’´`-]/u.test(word)).map(bare)))
for (const entry of said) {
  const list = words(entry.text)
  list.forEach((word, index) => {
    if (word.length > 2) keep(bare(word), formOf(word), entry)
    const next = list[index + 1]
    if (next === undefined || !(PARTICLE.test(next) || (word.length > 3 && next.length > 3))) return
    if (joined.has(bare(word + next)) && entry.text.includes(`${word} ${next}`)) keep(bare(word + next), `${formOf(word)} ${formOf(next)}`, entry)
  })
}
/** "deals" and "deal's" are two words, and so are "its" and "it's". */
const apostropheOnly = (one, other) => one.replaceAll(/['’´`]/gu, '') === other.replaceAll(/['’´`]/gu, '') && /['’´`]/u.test(one) !== /['’´`]/u.test(other)
/** Written several ways, and not only because one is a name. */
const spelled = [...forms].flatMap(([key, ways]) => {
  if (ways.size < 2 || /^\d+$/u.test(key)) return []
  const list = [...ways].map(([form, { count, places }]) => ({ form, count, places })).sort((a, b) => b.count - a.count)
  if (list.slice(1).every(({ form }) => list.some((other) => other.form !== form && apostropheOnly(form, other.form))) && !list.some(({ form }) => /[’´`]/u.test(form) && list.some((other) => other.form === form.replaceAll(/[’´`]/gu, "'")))) return []
  return [{ key, ways: list, total: list.reduce((sum, { count }) => sum + count, 0) }]
}).sort((a, b) => b.ways.slice(1).reduce((s, w) => s + w.count, 0) - a.ways.slice(1).reduce((s, w) => s + w.count, 0))

const counts = (word) => {
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}-])${word.replaceAll(/[.*+?^$()|[\]\\]/gu, '\\$&').replaceAll(' ', '\\s+')}(?:s|es|ed|ing|r|n|t|te|et|en|er|e|re|ren|rne|ere|erne)?(?![\\p{L}\\p{N}-])`, 'iu')
  const hits = said.filter(({ text }) => (STARTS.has(word) ? pattern.exec(text)?.index === 0 && text.length < 40 : pattern.test(text)))
  return { word, count: hits.length, places: hits.slice(0, 5).map(({ place, text }) => `${place} "${text.slice(0, 50)}"`) }
}
const family = (list) => list.map(counts).filter(({ count }) => count > 0)
const against = Object.entries(glossary).map(([wanted, others]) => ({ wanted, others: family(others) })).filter(({ others }) => others.length > 0)
const mixed = Object.entries(FAMILIES).map(([idea, list]) => ({ idea, used: family(list).sort((a, b) => b.count - a.count) })).filter(({ used }) => used.length > 1)

/** A name made of two (`PayDesk`) that is nearly another one: the same half and a half that is close, or one that leads the other by a letter or two. */
const apart = (a, b) => { let row = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i += 1) { const next = [i]; for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next } return row[b.length] }
const names = new Map()
for (const { text, place } of said) for (const word of words(text)) if (/^\p{Lu}\p{Ll}+\p{Lu}[\p{L}\p{N}]+$/u.test(word)) { const one = names.get(word) ?? { word, count: 0, places: [] }; one.count += 1; if (one.places.length < 3) one.places.push(place); names.set(word, one) }
const halves = (word) => /^(\p{Lu}\p{Ll}+)(.+)$/u.exec(word).slice(1)
const nearly = [...names.values()].flatMap((a, i, all) => all.slice(i + 1).filter((b) => { const [p, q] = [halves(a.word), halves(b.word)]; const same = p[0] === q[0] ? [p[1], q[1]] : p[1] === q[1] ? [p[0], q[0]] : null; return same !== null && !/^(?:s|es|n|en|er)$/u.test(a.word.startsWith(b.word) ? a.word.slice(b.word.length) : b.word.startsWith(a.word) ? b.word.slice(a.word.length) : '') && same[0].toLowerCase() !== same[1].toLowerCase() && same[0][0].toLowerCase() === same[1][0].toLowerCase() && apart(same[0].toLowerCase(), same[1].toLowerCase()) <= 3 }).map((b) => [a, b].sort((x, y) => y.count - x.count)))

/** Labels that do the same job have the same name in the code (`editTitle`, `delete`), and mostly begin alike. The one that does not is told, in any language. */
const jobs = new Map()
for (const entry of said) if (entry.key !== null && entry.key.length > 2 && words(entry.text).length > 0) jobs.set(entry.key, [...(jobs.get(entry.key) ?? []), entry])
const alone = [...jobs].flatMap(([key, list]) => {
  // The same text said again tells nothing new.
  const once = [...new Map(list.map((entry) => [entry.text, entry])).values()]
  if (once.length < 4) return []
  const first = new Map()
  for (const entry of once) { const word = words(entry.text)[0].toLowerCase(); first.set(word, [...(first.get(word) ?? []), entry]) }
  const [most, ...rest] = [...first].sort((a, b) => b[1].length - a[1].length)
  const other = rest.flatMap(([, entries]) => entries)
  return most[1].length >= 3 && other.length > 0 && other.length <= once.length * 0.34 && /\p{L}{2}/u.test(most[0]) ? [{ key, usual: most[0], times: most[1].length, others: other.map(({ text, place }) => ({ text: text.slice(0, 70), place })) }] : []
}).sort((a, b) => b.times / (b.others.length || 1) - a.times / (a.others.length || 1))

const short = said.filter(({ text }) => words(text).length > 1 && words(text).length < 6 && !/[.!?…]$/u.test(text) && /^\p{Lu}/u.test(text))
const titled = short.filter(({ text }) => words(text).slice(1).filter((word) => word.length > 3).every((word) => /^\p{Lu}/u.test(word)) && words(text).slice(1).some((word) => word.length > 3))
const marks = [['…', '...'], ['“', '"'], ['’', "'"]].map(([curly, plain]) => ({ curly, plain, a: said.filter(({ text }) => text.includes(curly)).length, b: said.filter(({ text }) => text.includes(plain)).length })).filter(({ a, b }) => a > 0 && b > 0)

if (args.json) console.log(JSON.stringify({ files: looked, texts: said.length, against, nearly, spelled, alone, mixed, titleCase: { titled: titled.length, of: short.length }, marks }, null, 1))
else {
  if (said.length === 0) fail(`no texts found in ${looked} files: name the folder that holds the pages or the language files`)
  console.log(`${said.length} texts in ${looked} files\n`)
  if (against.length > 0) console.log(`## Against the glossary: ${against.length}\n${against.map(({ wanted, others }) => `- "${wanted}", but ${others.map(({ word, count, places }) => `"${word}" ${count}x (${places[0]})`).join(', ')}`).join('\n')}\n`)
  if (nearly.length > 0) console.log(`## Two names that are nearly one: ${nearly.length}\nIf they are one thing, everybody sees it.\n${nearly.slice(0, top).map((pair) => `- ${pair.map(({ word, count, places }) => `"${word}" ${count}x (${places.join(', ')}${count > places.length ? ', ...' : ''})`).join(' and ')}`).join('\n')}\n`)
  if (spelled.length > 0) console.log(`## Written several ways: ${spelled.length}\n${spelled.slice(0, top).map(({ ways }) => `- ${ways.map(({ form, count, places }) => `"${form}" ${count}x${count <= 3 ? ` (${places.join(', ')})` : ''}`).join(', ')}`).join('\n')}${spelled.length > top ? `\n- and ${spelled.length - top} more (--top, --json)` : ''}\n`)
  if (alone.length > 0) console.log(`## Same job, another word: ${alone.length}\nLabels under one name in the code that begin alike, but for these.\n${alone.slice(0, top).map(({ key, usual, times, others }) => `- ${key}: "${usual} ..." ${times}x, but ${others.slice(0, 4).map(({ text, place }) => `"${text}" (${place})`).join(', ')}${others.length > 4 ? ` and ${others.length - 4} more` : ''}`).join('\n')}${alone.length > top ? `\n- and ${alone.length - top} more (--top, --json)` : ''}\n`)
  if (mixed.length > 0) console.log(`## Several words for one idea: ${mixed.length}\nNot always wrong: "remove" from a list and "delete" for good are two things. Ask of each whether the reader is meant to see a difference.\n${mixed.map(({ idea, used }) => `- ${idea}: ${used.map(({ word, count, places }, index) => `"${word}" ${count}x${index > 0 && count <= Math.max(5, used[0].count / 4) ? ` (${places.join(', ')}${count > places.length ? ', ...' : ''})` : ''}`).join(', ')}`).join('\n')}\n`)
  if (short.length > 9 && titled.length > 0 && titled.length < short.length) console.log(`## Capitals\n${titled.length} of ${short.length} short labels Have Every Word In Capitals, the others do not. ${titled.length < short.length / 2 ? `For example ${titled.slice(0, 3).map(({ text, place }) => `"${text}" (${place})`).join(', ')}.` : ''}\n`)
  if (marks.length > 0) console.log(`## Marks\n${marks.map(({ curly, plain, a, b }) => `- ${curly} in ${a} texts, ${plain} in ${b}`).join('\n')}`)
}
