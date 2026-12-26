#!/usr/bin/env node
/* Does the page fit? Opens it at many widths and measures what a person would trip over.
 *   node fit.mjs http://localhost:3000/ http://localhost:3000/cart [--widths 320,390,768,1024,1440]
 *     [--long]               the same with every label 40% longer, as a translation would be
 *     [--wait "main"]        a selector to wait for      [--state auth.json]  a Playwright storage state, for pages behind sign-in
 *     [--shots <folder>]     a picture of every width    [--dark] [--json] [--root <project with Playwright>] */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fail, parseArgs } from './shared.mjs'
import { openBrowser, sayIfElsewhere, settle } from './browser.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['long', 'dark', 'json'], values: ['widths', 'wait', 'state', 'shots', 'root'] })
if (args._.length === 0) fail('give at least one address', { help: true })
const widths = (args.widths ?? '320,360,390,768,1024,1440').split(',').map(Number)
if (!widths.every((width) => Number.isInteger(width) && width >= 200)) fail('--widths wants whole numbers from 200, with commas between')
const browser = await openBrowser(resolve(args.root ?? '.'))
if (args.shots) mkdirSync(args.shots, { recursive: true })

const RULES = {
  'sideways scroll': 'the page can be pushed sideways; the elements named reach past the edge',
  'text cut off': 'letters are hidden by the box they are in, with nothing to say so',
  'text over text': 'two pieces of text are printed on each other',
  'lines touch': 'a heading of several lines has less height for a line than its letters need',
  'hard to read': 'too little contrast with what is behind it (WCAG AA asks 4.5, and 3 for large letters)',
  'target under 24 px': 'too small, and too close to the next one, to press for many people (WCAG 2.2 AA, 2.5.8)',
  'field zooms the page': 'text in a field under 16 px makes an iPhone zoom in when it is pressed',
  'picture out of shape': 'shown wider or taller than it is',
  'text under 12 px': 'hard to read on a phone',
  'target under 44 px': 'smaller than a thumb wants on a touch screen',
}
const LOOK = new Set(['text under 12 px', 'target under 44 px'])

function measure({ touch }) {
  const out = []
  const wide = document.documentElement.clientWidth
  const name = (el) => {
    const own = el.id ? `#${el.id}` : el.getAttribute('data-testid') ? `[data-testid=${el.getAttribute('data-testid')}]` : `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/u).slice(0, 2).join('.')}` : ''}`
    const text = (el.innerText ?? el.getAttribute('aria-label') ?? el.value ?? '').trim().replace(/\s+/gu, ' ').slice(0, 40)
    return text ? `${own} "${text}"` : own
  }
  const add = (rule, el, detail) => out.push({ rule, what: name(el), detail })
  const seen = (el, style = getComputedStyle(el)) => {
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) return false
    // What a closed <details> holds has a place on the page and is not drawn.
    if (el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true, contentVisibilityAuto: true }) === false) return false
    const box = el.getBoundingClientRect()
    // One dot is how text is kept for screen readers alone.
    return box.width > 1 && box.height > 1 && !el.closest('[aria-hidden=true],[inert]') && !(style.clip !== 'auto' && style.position === 'absolute')
  }
  const scrollsInside = (el) => {
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) if (/(?:auto|scroll|hidden|clip)/u.test(getComputedStyle(up).overflowX)) return true
    return false
  }
  const all = [], frames = []
  /** Into open shadow roots too: that is where web components keep what people see. */
  const gather = (from) => { for (const el of from.querySelectorAll('*')) { if (el.tagName === 'IFRAME') frames.push(el); if (!el.closest('svg') || el.tagName.toLowerCase() === 'svg') all.push(el); if (el.shadowRoot) gather(el.shadowRoot) } }
  gather(document.body)
  if (document.documentElement.scrollWidth > wide + 1) {
    const before = out.length
    const past = all.filter((el) => seen(el) && el.getBoundingClientRect().right + scrollX > wide + 1 && !scrollsInside(el))
    // The innermost ones are the cause; what holds them is only pushed out with them.
    for (const el of past.filter((one) => !past.some((other) => other !== one && one.contains(other))).slice(0, 4)) add('sideways scroll', el, `${Math.round(el.getBoundingClientRect().right + scrollX - wide)} px past ${wide}`)
    // A long word or address runs out of a box that itself stays inside.
    if (out.length === before) {
      const range = document.createRange()
      const long = all.filter((el) => seen(el) && !scrollsInside(el)).flatMap((el) => [...el.childNodes].filter((node) => node.nodeType === 3 && node.data.trim() !== '').map((node) => { range.selectNodeContents(node); return { el, right: Math.max(...[...range.getClientRects()].map((line) => line.right), 0) + scrollX } })).filter(({ right }) => right > wide + 1).sort((a, b) => b.right - a.right)
      for (const { el, right } of long.slice(0, 4)) add('sideways scroll', el, `its text runs ${Math.round(right - wide)} px past ${wide}: a word that cannot break`)
    }
    if (out.length === before) out.push({ rule: 'sideways scroll', what: 'the page', detail: `${document.documentElement.scrollWidth - wide} px wider than ${wide}, and no element or text to blame: look for a ::before or ::after, a transform or a wide shadow` })
  }
  const pen = document.createElement('canvas').getContext('2d')
  /** From the top of the tallest letter in this text to the foot of the lowest, as they are really drawn. */
  const ink = (el, style) => {
    const said = el.innerText.replaceAll(/\s+/gu, '')
    pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = pen.measureText(style.textTransform === 'uppercase' ? said.toUpperCase() : said)
    return up + Math.max(0, down)
  }
  const TARGET = 'button,a[href],input:not([type=hidden]),select,textarea,[role=button],[role=tab],[role=switch],[role=checkbox],summary'
  const middles = all.filter((el) => el.matches(TARGET) && seen(el)).map((el) => { const b = el.getBoundingClientRect(); return { el, x: b.left + b.width / 2, y: b.top + b.height / 2, b } })
  /** The rule lets a small target be where a circle of 24 px round it touches no other target. */
  const alone = (el, box) => {
    const x = box.left + box.width / 2, y = box.top + box.height / 2
    return middles.every((other) => other.el === el || other.el.contains(el) || el.contains(other.el) || Math.hypot(Math.max(other.b.left - x, 0, x - other.b.right), Math.max(other.b.top - y, 0, y - other.b.bottom)) >= 12)
  }
  const dot = document.createElement('canvas')
  dot.width = dot.height = 1
  const paint = dot.getContext('2d', { willReadFrequently: true })
  /** Any CSS colour as red, green, blue and how solid it is. */
  const rgba = (css) => { paint.clearRect(0, 0, 1, 1); paint.fillStyle = css; paint.fillRect(0, 0, 1, 1); const [red, green, blue, a] = paint.getImageData(0, 0, 1, 1).data; return [red, green, blue, a / 255] }
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1)
  const light = (colour) => { const [x, y, z] = colour.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * x + 0.7152 * y + 0.0722 * z }
  /** What is painted behind the middle of a text. Null when that is a picture, a gradient or a drawing: only eyes can judge those. */
  const behind = (el, line) => {
    const y = line.top + line.height / 2
    scrollTo(0, Math.max(0, y - innerHeight / 2))
    const stack = document.elementsFromPoint(Math.min(wide - 1, Math.max(0, line.left + line.width / 2)), y - scrollY)
    scrollTo(0, 0)
    const from = stack.indexOf(el)
    if (from < 0) return null
    const layers = []
    for (const under of [...stack.slice(from), document.documentElement]) {
      const style = getComputedStyle(under)
      if (/^(?:img|video|canvas|svg|picture|iframe)$/iu.test(under.tagName) || style.backgroundImage !== 'none' || style.mixBlendMode !== 'normal' || (style.backdropFilter ?? 'none') !== 'none') return null
      const colour = rgba(style.backgroundColor)
      if (colour[3] > 0) layers.push(colour)
      if (colour[3] === 1) break
    }
    const ground = layers.at(-1)?.[3] === 1 ? layers.pop() : rgba(getComputedStyle(document.documentElement).colorScheme.includes('dark') && matchMedia('(prefers-color-scheme: dark)').matches ? '#121212' : '#fff')
    return layers.reduceRight((under, top) => over(top, under), ground)
  }
  const texts = []
  for (const el of all) {
    const style = getComputedStyle(el)
    if (!seen(el, style)) continue
    const box = el.getBoundingClientRect()
    const own = [...el.childNodes].filter((node) => node.nodeType === 3 && node.data.trim() !== '')
    if (own.length > 0) {
      const size = parseFloat(style.fontSize)
      if (size < 12) add('text under 12 px', el, `${size} px`)
      const hides = (value) => value === 'hidden' || value === 'clip'
      if (hides(style.overflowX) && el.scrollWidth > el.clientWidth + 1 && style.textOverflow !== 'ellipsis') add('text cut off', el, `${el.scrollWidth - el.clientWidth} px hidden`)
      if (hides(style.overflowY) && el.scrollHeight > el.clientHeight + size * 0.5 && style.webkitLineClamp === 'none' && el.clientHeight > 0) add('text cut off', el, `${el.scrollHeight - el.clientHeight} px hidden below`)
      const range = document.createRange()
      range.selectNodeContents(own[0])
      const line = [...range.getClientRects()].find((one) => one.width > 2 && one.height > 2)
      if (line !== undefined && !el.closest(':disabled,[aria-disabled=true]') && !/text/u.test(style.webkitBackgroundClip ?? '') && line.top + scrollY >= 0) {
        const ground = behind(el, line)
        let faint = 1
        for (let up = el; up; up = up.parentElement) faint *= Number(getComputedStyle(up).opacity)
        const ink = rgba(style.webkitTextFillColor || style.color)
        ink[3] *= faint
        if (ground !== null && ink[3] > 0) {
          const [a, b] = [light(over(ink, ground)), light(ground)], ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
          const asked = size >= 24 || (size >= 18.6 && Number(style.fontWeight) >= 700) ? 3 : 4.5
          if (ratio < asked - 0.05) add('hard to read', el, `${ratio.toFixed(1)} of ${asked}`)
        }
      }
      for (const node of own) {
        range.selectNodeContents(node)
        const lines = [...range.getClientRects()].filter((line) => line.width > 2 && line.height > 2)
        if (lines.length > 1 && size >= 20 && parseFloat(style.lineHeight) < ink(el, style) * 0.97 && new Set(lines.map((line) => Math.round(line.top))).size > 1) add('lines touch', el, `${Math.round(parseFloat(style.lineHeight))} px a line, the letters take ${Math.round(ink(el, style))}`)
        // The letters, without the air a line has above and below them.
        for (const line of lines) texts.push({ el, left: line.left, right: line.right, top: line.top + line.height * 0.22, bottom: line.bottom - line.height * 0.22 })
      }
    }
    if (el instanceof HTMLImageElement && el.naturalWidth > 0 && style.objectFit === 'fill' && box.height > 8) {
      const off = box.width / box.height / (el.naturalWidth / el.naturalHeight)
      if (off > 1.05 || off < 0.95) add('picture out of shape', el, `${Math.round(Math.abs(off - 1) * 100)}% ${off > 1 ? 'too wide' : 'too tall'}`)
    }
    if (el.matches(TARGET)) {
      // A link in running text is as tall as its line, which the rule allows. A label makes its field's target larger.
      const inText = el.tagName === 'A' && style.display === 'inline' && (el.parentElement?.innerText ?? '').trim().length > (el.innerText ?? '').trim().length + 12
      const label = el.labels?.[0]?.getBoundingClientRect()
      const [w, h] = [Math.max(box.width, label?.width ?? 0), Math.max(box.height, label?.height ?? 0)]
      if (!inText && Math.min(w, h) < 24 && !alone(el, box)) add('target under 24 px', el, `${Math.round(w)} x ${Math.round(h)}`)
      else if (!inText && touch && Math.min(w, h) < 43.5) add('target under 44 px', el, `${Math.round(w)} x ${Math.round(h)}`)
      if (touch && el.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=submit]):not([type=button]),select,textarea') && parseFloat(style.fontSize) < 16) add('field zooms the page', el, `${style.fontSize}`)
    }
  }
  texts.sort((a, b) => a.top - b.top)
  const told = new Set()
  for (let i = 0; i < texts.length && told.size < 6; i += 1) for (let j = i + 1; j < texts.length && texts[j].top < texts[i].bottom; j += 1) {
    const [a, b] = [texts[i], texts[j]]
    if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
    if (w < 4 || h < 3) continue
    // Only where both can be seen: a sheet over a page covers its words, and is meant to, and what is clipped away is not there.
    const [x, y] = [Math.max(a.left, b.left) + w / 2, Math.max(a.top, b.top) + h / 2]
    scrollTo(0, Math.max(0, y - innerHeight / 2))
    const stack = document.elementsFromPoint(Math.min(wide - 1, Math.max(0, x)), y - scrollY)
    scrollTo(0, 0)
    const solid = (el) => !/^(?:transparent|rgba\(.*,\s*0(?:\.\d+)?\))$/u.test(getComputedStyle(el).backgroundColor)
    const [ia, ib] = [a.el, b.el].map((one) => stack.findIndex((el) => el === one || one.contains(el)))
    if (ia < 0 || ib < 0 || stack.slice(Math.min(ia, ib), Math.max(ia, ib)).some(solid)) continue
    const key = name(a.el) + name(b.el)
    if (!told.has(key)) (told.add(key), add('text over text', a.el, `with ${name(b.el)}`))
  }
  return { out, frames: frames.filter((el) => seen(el)).length }
}

function lengthen() {
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const nodes = []
  while (walk.nextNode()) if (walk.currentNode.data.trim().length > 2 && !walk.currentNode.parentElement?.closest('script,style,code,pre,textarea')) nodes.push(walk.currentNode)
  for (const node of nodes) {
    const text = node.data.trimEnd()
    // Added to its last word, for that is where a compound language makes the trouble.
    if (/\p{L}/u.test(text)) node.data = text + text.replaceAll(/[^\p{L}]/gu, '').toLowerCase().slice(0, Math.min(14, Math.ceil(text.length * 0.4)))
  }
}

const found = new Map(), framed = new Map()
for (const url of args._) for (const width of widths) {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 780 : 900 }, reducedMotion: 'reduce', colorScheme: args.dark ? 'dark' : 'light', ...(args.state ? { storageState: args.state } : {}), hasTouch: width <= 820, isMobile: width <= 820 })
  const page = await context.newPage()
  await settle(page, url, args.wait)
  if (args.long) (await page.evaluate(lengthen), await page.waitForTimeout(150))
  const { out, frames } = await page.evaluate(measure, { touch: width <= 820 })
  if (frames > 0) framed.set(url, Math.max(framed.get(url) ?? 0, frames))
  for (const { rule, what, detail } of out) {
    const key = `${rule}\n${url}\n${what}`
    const entry = found.get(key) ?? { rule, url, what, detail, widths: [] }
    if (!entry.widths.includes(width)) entry.widths.push(width)
    found.set(key, entry)
  }
  if (args.shots) await page.screenshot({ path: join(args.shots, `${`${new URL(url).host}${new URL(url).pathname}`.replaceAll(/[^\w-]+/gu, '_') || 'home'}-${width}${args.long ? '-long' : ''}.png`), fullPage: true })
  sayIfElsewhere(url, page.url())
  await context.close()
}
await browser.close()
for (const [url, count] of framed) console.error(`${url} shows ${count} frame${count === 1 ? '' : 's'} (iframe) that ${count === 1 ? 'was' : 'were'} not looked into: open ${count === 1 ? 'it' : 'them'} by ${count === 1 ? 'its' : 'their'} own address.`)
const list = [...found.values()]
if (args.json) console.log(JSON.stringify(list, null, 1))
else {
  console.log(`${args._.length} page${args._.length === 1 ? '' : 's'} at ${widths.join(', ')} px${args.long ? ', labels 40% longer' : ''}\n`)
  for (const [rule, why] of Object.entries(RULES)) {
    const hits = list.filter((entry) => entry.rule === rule)
    if (hits.length === 0) continue
    console.log(`## ${rule}: ${hits.length}${LOOK.has(rule) ? ' (worth a look)' : ''}\n${why}`)
    for (const { url, what, detail, widths: at } of hits.slice(0, 15)) console.log(`- ${what}, ${detail}, at ${at.length === widths.length ? 'every width' : at.join(', ')}${args._.length > 1 ? ` on ${new URL(url).pathname}` : ''}`)
    if (hits.length > 15) console.log(`- and ${hits.length - 15} more (--json lists all)`)
    console.log('')
  }
  if (list.length === 0) console.log('Nothing found. Look at the pictures too (--shots): it cannot see what is ugly.')
}
