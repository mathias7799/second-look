#!/usr/bin/env node
/* The same thing from many pages, beside each other: how many kinds of it are there really?
 *   node sheet.mjs --of "button,[role=button],a.button" --out buttons.png shop=http://localhost:3000/ admin=http://localhost:3001/
 * Ways to say what: --of dialog, --of "input,select", --of h1, --of "[data-status]". Writes a picture, counts the kinds, and
 * names the kinds that are almost one: a corner two pixels off, a blue that is nearly the other blue. */
import { resolve } from 'node:path'
import { fail, parseArgs } from './shared.mjs'
import { openBrowser, settle } from './browser.mjs'
import { colourOf, difference } from './colour.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['json', 'dark'], values: ['of', 'out', 'width', 'wait', 'state', 'root', 'each'] })
if (args.of === undefined || args._.length === 0) fail('say what to look at (--of) and on which pages', { help: true })
const browser = await openBrowser(resolve(args.root ?? '.'))
const width = Number(args.width ?? 1280), each = Number(args.each ?? 14)
const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, reducedMotion: 'reduce', colorScheme: args.dark ? 'dark' : 'light', ...(args.state ? { storageState: args.state } : {}) })
const kinds = new Map(), rows = []
for (const pair of args._) {
  const [, name, url] = /^([^=/]+)=(.+)$/su.exec(pair) ?? [null, null, pair]
  const page = await context.newPage()
  await settle(page, url, args.wait)
  const label = name ?? new URL(url).pathname
  const shown = []
  for (const at of await page.locator(args.of).all()) {
    if (!(await at.isVisible().catch(() => false))) continue
    // What makes two of them look alike or not; size only as far as its height, for the words set its width.
    const look = await at.evaluate((el) => {
      const s = getComputedStyle(el), px = (value) => `${Math.round(parseFloat(value))}`
      const ground = (one) => { for (let e = one; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/, 0\)$|transparent/u.test(c)) return c } return 'white' }
      return { text: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 30), on: ground(el.parentElement), height: Math.round(el.getBoundingClientRect().height), key: { background: s.backgroundColor, colour: s.color, corner: px(s.borderTopLeftRadius), border: `${px(s.borderTopWidth)} ${s.borderTopStyle} ${s.borderTopWidth === '0px' ? '' : s.borderTopColor}`.trim(), type: `${px(s.fontSize)}/${s.fontWeight} ${s.fontFamily.split(',')[0].replaceAll(/["']/gu, '')}`, case: s.textTransform, padding: `${px(s.paddingTop)} ${px(s.paddingLeft)}`, shadow: s.boxShadow === 'none' ? 'none' : s.boxShadow.slice(0, 60) } }
    })
    const id = JSON.stringify(look.key)
    const kind = kinds.get(id) ?? { ...look.key, count: 0, pages: new Map() }
    kind.count += 1
    kind.pages.set(label, [...new Set([...(kind.pages.get(label) ?? []), look.text])])
    if (!kinds.has(id)) kinds.set(id, kind)
    if (shown.length < each && !shown.some(({ id: other }) => other === id)) {
      const shot = await at.screenshot({ timeout: 4_000 }).catch(() => null)
      if (shot !== null) shown.push({ id, shot: shot.toString('base64'), text: look.text, on: look.on })
    }
  }
  rows.push({ label, shown })
  await page.close()
}
const list = [...kinds.values()].map((kind) => ({ ...kind, pages: Object.fromEntries(kind.pages) })).sort((a, b) => b.count - a.count)
/* Two kinds that differ by less than anybody chooses on purpose: likely one kind, and one of them drifted. */
const numbers = (text) => (text.match(/-?\d+(?:\.\d+)?/gu) ?? []).map(Number)
const close = (field, a, b) => {
  if (a === b) return true
  if (field === 'background' || field === 'colour') { const [x, y] = [colourOf(a), colourOf(b)]; return x !== null && y !== null && difference(x, y) < 4 }
  if (field === 'corner' || field === 'padding') { const [x, y] = [numbers(a), numbers(b)]; return x.length === y.length && x.every((value, i) => Math.abs(value - y[i]) <= 2) && !(x.every((value) => value === 0) || y.every((value) => value === 0)) }
  if (field === 'type') { const [x, y] = [a, b].map((text) => /^(\d+)\/(\S+) (.*)$/u.exec(text)); return x !== null && y !== null && x[3] === y[3] && x[2] === y[2] && Math.abs(x[1] - y[1]) <= 1 }
  return false
}
const FIELDS = ['background', 'colour', 'corner', 'border', 'type', 'case', 'padding', 'shadow']
const almost = []
list.forEach((a, i) => list.slice(i + 1).forEach((b) => { const differs = FIELDS.filter((field) => a[field] !== b[field]); if (differs.length > 0 && differs.every((field) => close(field, a[field], b[field]))) almost.push({ kinds: [i + 1, list.indexOf(b) + 1], counts: [a.count, b.count], differs: differs.map((field) => `${field} ${a[field]} / ${b[field]}`) }) }))
if (args.out !== undefined) {
  const number = new Map([...kinds.entries()].map(([id, kind]) => [id, list.findIndex((one) => FIELDS.every((field) => one[field] === kind[field])) + 1]))
  const safe = (text) => text.replaceAll(/[&<>"]/gu, (c) => `&#${c.charCodeAt(0)};`)
  const page = await context.newPage()
  await page.setContent(`<!doctype html><style>body{font:14px system-ui;margin:0;padding:24px;background:#d9d9d9;color:#111;width:${width - 48}px}h2{font-size:15px;margin:22px 0 8px}div{display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end}figure{margin:0}span{display:block;padding:10px}img{display:block;max-width:420px;max-height:260px;zoom:.5}figcaption{font-size:11px;margin-top:3px;max-width:200px}</style>${rows.map(({ label, shown }) => `<h2>${safe(label)}</h2><div>${shown.map(({ id, shot, on }) => `<figure><span style="background:${on}"><img src="data:image/png;base64,${shot}"></span><figcaption>kind ${number.get(id)}</figcaption></figure>`).join('') || 'none here'}</div>`).join('')}`)
  await page.waitForTimeout(150)
  await page.locator('body').screenshot({ path: args.out })
}
await browser.close()
if (kinds.size === 0) fail(`nothing on ${args._.length === 1 ? 'that page' : 'those pages'} matches ${args.of}`)
if (args.json) console.log(JSON.stringify({ kinds: list, almost }, null, 1))
else {
  const total = list.reduce((sum, { count }) => sum + count, 0)
  console.log(`${total} of "${args.of}" on ${rows.length} page${rows.length === 1 ? '' : 's'}: ${list.length} kinds.${args.out ? ` Picture: ${args.out}` : ''}\n`)
  list.slice(0, 20).forEach((kind, index) => console.log(`${index + 1}. ${kind.count}x on ${Object.entries(kind.pages).map(([page, texts]) => `${page} (${texts.slice(0, 3).map((text) => `"${text.replaceAll('\n', ' ')}"`).join(', ')}${texts.length > 3 ? ', ...' : ''})`).join(', ')}: ${kind.background} with ${kind.colour}, corner ${kind.corner}, border ${kind.border}, ${kind.type}${kind.case === 'none' ? '' : ` ${kind.case}`}, padding ${kind.padding}, shadow ${kind.shadow}`))
  if (almost.length > 0) console.log(`\n## Almost one kind: ${almost.length}\nToo close to be two on purpose. The rarer one is likely the slip; ask before joining them.\n${almost.slice(0, 12).map(({ kinds: [x, y], counts, differs }) => `- kind ${x} (${counts[0]}x) and kind ${y} (${counts[1]}x): ${differs.join('; ')}`).join('\n')}`)
  if (list.length > 20) console.log(`- and ${list.length - 20} more (--json)`)
}
