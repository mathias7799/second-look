#!/usr/bin/env node
/* What the interface is really made of: every colour, corner, type size, shadow and duration in the code, how often, and
 * which are almost the same as another. Reads files only.
 *   node drift.mjs [folder ...] [--root <project>] [--split <depth>] [--json]
 * --split groups by the first folders of the path, so two apps can be held side by side (default 2). */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fail, parseArgs } from './shared.mjs'
import { colourOf, difference, hexOf } from './colour.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['json'], values: ['root', 'split', 'top'] })
const root = resolve(args.root ?? '.')
const depth = Number(args.split ?? 2)
const top = Number(args.top ?? 12)
const SKIP = new Set(['node_modules', 'dist', 'build', 'coverage', '.git', '.next', '.turbo', '.claude', 'vendor', 'public', 'out', '__snapshots__', 'generated', 'fixtures'])
const LOOKED_AT = /\.(?:css|scss|sass|less|tsx|jsx|vue|svelte|astro|html|ts|js|mjs)$/u
const NOT = /(?:\.(?:test|spec|stories|min|d)\.|\.config\.)/u

function* files(path) {
  const info = statSync(path, { throwIfNoEntry: false })
  if (info === undefined) return
  if (info.isFile()) return void (yield path)
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (entry.isDirectory() ? SKIP.has(entry.name) : !LOOKED_AT.test(entry.name) || NOT.test(entry.name)) continue
    yield* files(join(path, entry.name))
  }
}

const COLOUR = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgb|hsl|oklch|oklab)a?\([^()]*\)/giu
/** Property in a stylesheet or a style object, and the same said as a utility class. */
const KINDS = {
  corner: [/(?:border-radius|borderRadius)['"]?\s*:\s*['"]?([\d.]+(?:px|rem|em|%)?)(?=['";,\s}])/gu, /\brounded(?:-[trblse]{1,2})?-(\[[^\]]+\]|none|xs|sm|md|lg|xl|[2-4]xl|full)(?![\w-])/gu],
  'type size': [/(?:font-size|fontSize)['"]?\s*:\s*['"]?([\d.]+(?:px|rem|em)?)(?=['";,\s}])/gu, /\btext-(\[[\d.]+(?:px|rem|em)\]|xs|sm|base|lg|xl|[2-9]xl)(?![\w-])/gu],
  shadow: [/(?:box-shadow|boxShadow)['"]?\s*:\s*['"]?([^;'"\n}]{3,80})/gu, /\bshadow-(\[[^\]]+\]|xs|sm|md|lg|xl|2xl|none|inner)(?![\w-])/gu],
  duration: [/(?:transition|animation)(?:-duration|Duration)?['"]?\s*:\s*[^;\n]*?\b([\d.]+m?s)\b/gu, /\bduration-(\[[^\]]+\]|\d+)(?![\w-])/gu],
}

/** Tailwind's own palette, which goes round whatever names the project gave its colours. */
const PALETTE = /(?<![\w-])(?:bg|text|border|ring|fill|stroke|from|via|to|divide|outline|decoration|accent|caret|placeholder)(?:-[trblxy])?-((?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})(?![\w-])/gu

/** `bg-card` where no `--color-card` exists draws nothing at all, and nobody is told. Only asked where the names are declared in CSS (Tailwind 4). */
const NAMED = /(?<![\w-])(bg|text|border|ring|fill|stroke|from|via|to|divide|outline|decoration|accent|caret|placeholder)(?:-[trblxyse])?-([a-z][a-z0-9]*(?:-[a-z0-9]+)*)(?:\/(?:\d+|\[[^\]]+\]))?(?![\w-])/gu
/** The same prefixes with a word that is no colour. */
const NO_COLOUR = new Set('xs sm base lg xl left right center justify start end wrap nowrap balance pretty ellipsis clip current transparent inherit white black none auto cover contain fixed local scroll repeat no-repeat repeat-x repeat-y repeat-round repeat-space top bottom solid dashed dotted double hidden collapse separate inset reverse x y t b l r s e tl tr bl br x-reverse y-reverse shadow opacity spacing offset wavy from-font slice clone color box width style radius dashoffset dasharray linecap linejoin miterlimit transform align indent overflow rendering anchor image emphasis orientation combine underline'.split(' '))
const NO_COLOUR_START = /^(?:gradient|linear|radial|conic|blend|clip|origin|opacity|spacing|offset|shadow|left|right|top|bottom|center|no|repeat|\d)/u
/** A test id, an id or a selector is no class, and what stands in [square brackets] is CSS of its own. */
const NOT_CLASSES = /(?:\b(?:data-[\w-]+|id|name|key|htmlFor|for|type|role|aria-[\w-]+)\s*=\s*\{?|(?:TestId|querySelector(?:All)?|getElementById|closest|matches|locator)\(\s*)$/u
const asked = new Map()

const where = new Map(Object.keys({ colour: 1, palette: 1, ...KINDS }).map((kind) => [kind, new Map()]))
const tokens = new Map()
const note = (kind, value, file, line, group) => {
  const kindMap = where.get(kind)
  const entry = kindMap.get(value) ?? { value, count: 0, groups: new Map(), places: [] }
  entry.count += 1
  entry.groups.set(group, (entry.groups.get(group) ?? 0) + 1)
  if (entry.places.length < 5) entry.places.push(`${file}:${line}`)
  kindMap.set(value, entry)
}

const declared = new Set(), written = new Set()
/** A set of colours that comes in from outside: which names exist cannot be told from here. */
let brought = false
let looked = 0
for (const start of args._.length > 0 ? args._ : ['.']) for (const path of files(resolve(root, start))) {
  const text = readFileSync(path, 'utf8')
  if (text.length > 1_500_000) continue
  looked += 1
  const file = relative(root, path)
  const group = file.split(/[\\/]/u).slice(0, -1).slice(0, depth).join('/') || '.'
  const markup = /\.(?:ts|js|mjs)$/u.test(path)
  if (/\.(?:css|s[ac]ss|less)$/u.test(path)) {
    if (/@plugin\s+["'](?!@tailwindcss\/)|@config\s+["']/u.test(text)) brought = true
    for (const [, name] of text.matchAll(/(?:@utility\s+|\.)([a-z][\w-]*)/gu)) written.add(name)
  }
  // A style sheet kept in a string of code declares its classes too.
  else for (const [, name] of text.matchAll(/\.([a-z][\w-]*)(?=[\s.:>+~,[]*[^;{}`'"]*\{)/gu)) written.add(name)
  // Tailwind 4 makes its classes from the names in @theme.
  if (/\.css$/u.test(path) && /@theme\b/u.test(text)) for (const [, name] of text.matchAll(/--(?:color|text|background-image|shadow|border-width|stroke-width)-([\w-]+)\s*:/gu)) declared.add(name)
  text.split('\n').forEach((line, index) => {
    if (line.length > 5_000 || /^\s*(?:\/\/|\*|\/\*)/u.test(line)) return
    // A named value is a token where it is given its value, and use of a token where it is not.
    const token = /^\s*(--[\w-]+)\s*:\s*([^;]+)/u.exec(line)
    for (const match of line.matchAll(COLOUR)) {
      const colour = colourOf(match[0])
      if (colour === null) continue
      if (token !== null && token[2].trim() !== match[0]) continue
      if (token !== null) tokens.set(`${token[1]} ${hexOf(colour)}`, { name: token[1], hex: hexOf(colour), colour, place: `${file}:${index + 1}` })
      else note('colour', hexOf(colour), file, index + 1, group)
    }
    if (token !== null) return
    if (!markup && !/\.(?:html|css|s[ac]ss|less)$/u.test(path)) for (const quoted of line.matchAll(/(["'`])((?:(?!\1).)*)\1/gu)) for (const [full, prefix, name] of NOT_CLASSES.test(line.slice(0, quoted.index)) ? [] : quoted[2].replaceAll(/\[[^\]]*\]/gu, '[]').matchAll(NAMED)) {
      if (NO_COLOUR.has(name) || NO_COLOUR_START.test(name) || /-\d{2,3}$/u.test(name) || /^[trblxyse]{1,2}-\d+$/u.test(name) || /^\d*xl$/u.test(name) || (prefix === 'to' && name === 'do')) continue
      const entry = asked.get(name) ?? { name, count: 0, places: [], classes: new Set() }
      entry.count += 1
      entry.classes.add(full.split('/')[0])
      if (entry.places.length < 5 && !entry.places.includes(`${file}:${index + 1}`)) entry.places.push(`${file}:${index + 1}`)
      asked.set(name, entry)
    }
    if (!markup) for (const match of line.matchAll(PALETTE)) note('palette', match[1], file, index + 1, group)
    for (const [kind, patterns] of Object.entries(KINDS)) {
      patterns.forEach((pattern, which) => {
        // Utility names in plain code are often other words; in markup they are classes.
        if (which === 1 && markup) return
        for (const match of line.matchAll(pattern)) note(kind, match[1].replace(/^\[|\]$/gu, '').trim(), file, index + 1, group)
      })
    }
  })
}

if (looked === 0) fail(`no stylesheets, pages or components found in ${args._.length > 0 ? args._.join(', ') : root}`)
const colours = [...where.get('colour').values()].sort((a, b) => b.count - a.count)
/** A name can have a value for light and one for dark: each is a value to keep to. */
const named = [...tokens.values()]
const names = new Set(named.map(({ name }) => name)).size
/** Every `--color-*`, `--text-*` and so on that is given a value, also one that points at another. */
const missing = declared.size === 0 || brought ? [] : [...asked.values()].filter(({ name, classes }) => !declared.has(name) && ![...classes].every((one) => written.has(one))).map(({ classes, ...rest }) => ({ ...rest, classes: [...classes] })).sort((a, b) => b.count - a.count)
/** Written out though a token holds it, or something nobody could tell from it. */
const offToken = colours.flatMap((entry) => {
  const colour = colourOf(entry.value)
  const near = named.map((token) => ({ token, apart: difference(colour, token.colour) })).sort((a, b) => a.apart - b.apart)[0]
  return near === undefined ? [] : [{ ...entry, token: near.token.name, tokenHex: near.token.hex, apart: near.apart }]
})
const twins = []
colours.forEach((a, index) => {
  for (const b of colours.slice(index + 1)) {
    const apart = difference(colourOf(a.value), colourOf(b.value))
    if (apart > 0 && apart < 2) twins.push({ a: a.value, b: b.value, apart, counts: [a.count, b.count], places: [a.places[0], b.places[0]] })
  }
})
twins.sort((x, y) => Math.min(...y.counts) - Math.min(...x.counts))

const said = ({ groups }) => [...groups].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([group, count]) => `${group} ${count}`).join(', ')
if (args.json) {
  const plain = (entry) => ({ ...entry, groups: Object.fromEntries(entry.groups) })
  console.log(JSON.stringify({ files: looked, tokens: named.map(({ name, hex, place }) => ({ name, hex, place })), colours: offToken.length > 0 ? offToken.map(plain) : colours.map(plain), twins, missing, palette: [...where.get('palette').values()].sort((a, b) => b.count - a.count).map(plain), ...Object.fromEntries(Object.keys(KINDS).map((kind) => [kind, [...where.get(kind).values()].sort((a, b) => b.count - a.count).map(plain)])) }, null, 1))
} else {
  console.log(`${looked} files. ${colours.length} colours written out, ${names} colour tokens.\n`)
  const exact = offToken.filter(({ apart }) => apart < 0.5), close = offToken.filter(({ apart }) => apart >= 0.5 && apart < 2.5), far = offToken.filter(({ apart }) => apart >= 2.5)
  const list = (title, entries, line) => {
    if (entries.length === 0) return
    console.log(`## ${title}: ${entries.length}`)
    for (const entry of entries.slice(0, top)) console.log(`- ${line(entry)}`)
    if (entries.length > top) console.log(`- and ${entries.length - top} more (--top, --json)`)
    console.log('')
  }
  list('Classes with a colour name this project does not declare (Tailwind then draws nothing)', missing, (e) => `${e.classes.slice(0, 3).join(', ')} ${e.count}x: ${e.places.slice(0, 3).join(', ')}`)
  list('Written out though a token has it', exact, (e) => `${e.value} is ${e.token}, ${e.count}x: ${e.places.slice(0, 2).join(', ')}`)
  list('Almost a token', close, (e) => `${e.value} beside ${e.token} ${e.tokenHex} (${e.apart.toFixed(1)} apart), ${e.count}x: ${e.places.slice(0, 2).join(', ')}`)
  list(named.length > 0 ? 'Near no token' : 'Colours', named.length > 0 ? far : colours, (e) => `${e.value} ${e.count}x in ${said(e)}: ${e.places[0]}`)
  list('Pairs nobody can tell apart', twins, (e) => `${e.a} (${e.counts[0]}x) and ${e.b} (${e.counts[1]}x), ${e.apart.toFixed(1)} apart: ${e.places.join(', ')}`)
  if (named.length > 0) list('Palette classes that go round the tokens', [...where.get('palette').values()].sort((a, b) => b.count - a.count), (e) => `${e.value} ${e.count}x in ${said(e)}: ${e.places[0]}`)
  for (const kind of Object.keys(KINDS)) {
    const all = [...where.get(kind).values()].sort((a, b) => b.count - a.count)
    if (all.length === 0) continue
    // The few uses are where the drift is, so they keep their places; the many are the system.
    const [often, seldom] = [all.filter(({ count }) => count > 3), all.filter(({ count }) => count <= 3)]
    console.log(`## ${kind[0].toUpperCase()}${kind.slice(1)}s in use: ${all.length}`)
    if (often.length > 0) console.log(`- often: ${often.slice(0, 2 * top).map(({ value, count }) => `${value} ${count}x`).join(', ')}`)
    for (const e of seldom.slice(0, 2 * top)) console.log(`- seldom: ${e.value} ${e.count}x: ${e.places.join(', ')}`)
    if (seldom.length > 2 * top) console.log(`- and ${seldom.length - 2 * top} more seldom ones (--top, --json)`)
    console.log('')
  }
}
