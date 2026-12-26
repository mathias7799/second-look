#!/usr/bin/env node
/* Can the page be used, and does it keep still? Goes through it with the Tab key, looks whether each stop can be seen, and
 * watches what jumps while it loads and what goes on moving for people who asked for less movement.
 *   node hands.mjs http://localhost:3000/ http://localhost:3000/cart [--width 1280] [--stops 60]
 *     [--wait "main"] [--state auth.json] [--dark] [--json] [--root <project with Playwright>]
 * It presses Tab and nothing else: no form is sent and no button used. */
import { resolve } from 'node:path'
import { fail, parseArgs, whole } from './shared.mjs'
import { openBrowser, sayIfElsewhere, settle } from './browser.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['dark', 'json'], values: ['width', 'stops', 'wait', 'state', 'root'] })
if (args._.length === 0) fail('give at least one address', { help: true })
const width = whole(args, 'width', 1280, { least: 200 }), most = whole(args, 'stops', 60)
const browser = await openBrowser(resolve(args.root ?? '.'))
const RULES = {
  'focus not seen': 'the keyboard is here and nothing on the page shows it',
  'focus hidden': 'the keyboard is on something outside the page, covered or not shown',
  'keyboard stuck': 'Tab does not get past this',
  'only for a mouse': 'takes a click and cannot be reached with the keyboard: a real button or link can',
  'jumps while loading': 'moves what somebody may be about to press. Say how tall pictures and late parts are before they come',
  'keeps moving': 'still moves although the reader asked the system for less movement',
}

/** In the page: the element the keyboard is on, through open shadow roots, with a name to know it by. */
const HERE = () => {
  let el = document.activeElement
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement
  if (!el || el === document.body || el === document.documentElement) return null
  window.__stops ??= new Map()
  if (!window.__stops.has(el)) window.__stops.set(el, window.__stops.size)
  const box = el.getBoundingClientRect(), text = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title') || '').trim().replace(/\s+/gu, ' ').slice(0, 40)
  const x = box.left + box.width / 2, y = box.top + box.height / 2
  const root = el.getRootNode(), top = root.elementFromPoint?.(x, y)
  const label = el.labels?.[0]
  return {
    id: window.__stops.get(el), name: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${text ? ` "${text}"` : ''}`, frame: el.tagName === 'IFRAME',
    box: { x: box.left, y: box.top, width: box.width, height: box.height },
    // Many pages hide the real checkbox and draw its label: then the label is what must show it.
    drawn: label && (box.width < 3 || Number(getComputedStyle(el).opacity) === 0) ? (({ left, top: up, width: w, height: h }) => ({ x: left, y: up, width: w, height: h }))(label.getBoundingClientRect()) : null,
    shown: el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) !== false && box.width > 1 && box.height > 1,
    covered: top !== null && top !== undefined && top !== el && !el.contains(top) && !top.contains(el),
    inside: box.right > 0 && box.bottom > 0 && box.left < innerWidth && box.top < innerHeight,
  }
}

const found = []
for (const url of args._) {
  const add = (rule, what, detail = '') => { if (!found.some((one) => one.rule === rule && one.what === what && one.url === url)) found.push({ rule, url, what, detail }) }
  const context = await browser.newContext({ viewport: { width, height: 800 }, reducedMotion: 'reduce', colorScheme: args.dark ? 'dark' : 'light', ...(args.state ? { storageState: args.state } : {}) })
  const page = await context.newPage()
  await page.addInitScript(() => {
    window.__jumps = []
    try {
      new PerformanceObserver((list) => { for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__jumps.push({ by: entry.value, what: entry.sources.map(({ node, previousRect, currentRect }) => { const el = node?.nodeType === 3 ? node.parentElement : node; return el ? { name: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} "${(el.innerText ?? el.alt ?? '').trim().replace(/\s+/gu, ' ').slice(0, 40)}"`, by: Math.round(Math.abs(currentRect.top - previousRect.top) || Math.abs(currentRect.left - previousRect.left)) } : null }).filter(Boolean) }) }).observe({ type: 'layout-shift', buffered: true })
    } catch { /* this browser does not say */ }
  })
  await settle(page, url, args.wait)

  const jumps = await page.evaluate(() => window.__jumps)
  // 0.1 is where Google's Core Web Vitals stop calling it good.
  const total = jumps.reduce((sum, { by }) => sum + by, 0)
  const far = Math.max(0, ...jumps.flatMap(({ what }) => what.map(({ by }) => by)))
  if (total >= 0.1 || far >= 100) for (const { name, by } of jumps.sort((a, b) => b.by - a.by).flatMap(({ what }) => what).filter(({ by }) => by > 4).slice(0, 4)) add('jumps while loading', name, `by ${by} px (layout shift ${total.toFixed(2)}; from 0.1 it counts against the page)`)

  // Short changes of colour are no movement; what goes round for ever, or crosses the page, is.
  for (const one of await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').map((a) => { const t = a.effect?.getComputedTiming?.(), el = a.effect?.target; const moves = (a.effect?.getKeyframes?.() ?? []).some((frame) => ['transform', 'translate', 'rotate', 'scale', 'left', 'top', 'right', 'bottom', 'backgroundPosition', 'offsetDistance'].some((key) => frame[key] !== undefined && frame[key] !== 'none')); return { moves, endless: t?.iterations === Infinity, seconds: Number(t?.duration ?? 0) / 1000, name: el ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/u)[0]}` : ''}` : 'something' } }).filter(({ moves, endless }) => moves && endless))) add('keeps moving', one.name, `every ${one.seconds} s, without end`)

  await page.evaluate(() => { scrollTo(0, 0); document.activeElement?.blur?.() })
  const reached = new Set()
  let last = null, again = 0
  for (let i = 0; i < most; i += 1) {
    await page.keyboard.press('Tab')
    const at = await page.evaluate(HERE)
    if (at === null) { if (reached.size > 0) break; continue }
    if (at.id === last) { again += 1; if (again === 3) { if (!at.frame) add('keyboard stuck', at.name); break } continue }
    again = 0; last = at.id
    if (reached.has(at.id)) break
    reached.add(at.id)
    if (at.frame) continue
    const box = at.drawn ?? at.box
    if ((!at.shown && at.drawn === null) || !at.inside) { add('focus hidden', at.name, !at.shown ? 'it is not shown' : 'it is outside what is shown'); continue }
    if (at.covered && at.drawn === null) { add('focus hidden', at.name, 'something lies over it'); continue }
    // The ring may be anywhere near, so the two pictures decide: with the keyboard on it, and with it off.
    const clip = { x: Math.max(0, box.x - 8), y: Math.max(0, box.y - 8), width: Math.min(width - Math.max(0, box.x - 8), box.width + 16), height: Math.min(800 - Math.max(0, box.y - 8), box.height + 16) }
    if (clip.width < 2 || clip.height < 2) continue
    const look = () => page.screenshot({ clip, caret: 'initial', animations: 'disabled' })
    const on = await look()
    await page.evaluate(() => { let el = document.activeElement; while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement; window.__back = el; el.blur() })
    const off = await look()
    await page.evaluate(() => window.__back.focus({ preventScroll: true, focusVisible: true }))
    if (on.equals(off)) add('focus not seen', at.name)
  }

  for (const name of await page.evaluate(() => {
    const stop = 'a[href],button,input,select,textarea,summary,label,[tabindex]:not([tabindex="-1"]),[contenteditable=true],iframe,video[controls],audio[controls]'
    return [...document.querySelectorAll('[onclick],[role=button],[role=link],[role=tab],[role=checkbox],[role=switch],[role=menuitem],a:not([href]),div,span,li,img')]
      .filter((el) => el.checkVisibility?.() !== false && !el.closest('[inert],[aria-hidden=true],[aria-disabled=true],:disabled') && !el.matches(stop) && !el.closest(stop) && !el.querySelector(stop))
      .filter((el) => { const role = el.getAttribute('role'); if (role === 'tab' || role === 'menuitem') return false; if (el.hasAttribute('onclick') || ['button', 'link', 'checkbox', 'switch'].includes(role)) return true; return getComputedStyle(el).cursor === 'pointer' && getComputedStyle(el.parentElement).cursor !== 'pointer' })
      .map((el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} "${(el.innerText || el.getAttribute('aria-label') || el.getAttribute('alt') || '').trim().replace(/\s+/gu, ' ').slice(0, 40)}"`).slice(0, 12)
  })) add('only for a mouse', name)
  if (reached.size === 0) console.error(`${url}: Tab reached nothing in ${most} presses.`)
  else if (!args.json) console.log(`${url}: ${reached.size} stops${reached.size >= most ? ` (the most asked for; --stops ${most * 2} goes on)` : ''}`)
  sayIfElsewhere(url, page.url())
  await context.close()
}
await browser.close()
if (args.json) console.log(JSON.stringify(found, null, 1))
else {
  console.log('')
  for (const [rule, why] of Object.entries(RULES)) {
    const hits = found.filter((one) => one.rule === rule)
    if (hits.length === 0) continue
    console.log(`## ${rule}: ${hits.length}\n${why}\n${hits.slice(0, 15).map(({ what, detail, url }) => `- ${what}${detail ? `, ${detail}` : ''}${args._.length > 1 ? ` on ${new URL(url).pathname}` : ''}`).join('\n')}${hits.length > 15 ? `\n- and ${hits.length - 15} more (--json lists all)` : ''}\n`)
  }
  if (found.length === 0) console.log('Nothing found. The order of the stops, and what a screen reader says, are still for a person to judge.')
}
