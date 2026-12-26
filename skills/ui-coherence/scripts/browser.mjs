import { createRequire } from 'node:module'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fail } from './shared.mjs'

/** The project's own Playwright and a browser for it. `BROWSER_PATH` names another Chromium to use. */
export async function openBrowser(root) {
  const places = [root, ...['packages', 'apps', 'tools', 'tests', 'e2e'].flatMap((dir) => {
    const at = join(root, dir)
    return existsSync(at) ? [at, ...readdirSync(at).map((name) => join(at, name))] : []
  }), process.cwd()]
  for (const place of places) for (const name of ['playwright', 'playwright-core', '@playwright/test']) {
    let found
    try { found = createRequire(join(place, 'package.json'))(name) } catch { continue }
    if (found.chromium === undefined) continue
    try {
      return await found.chromium.launch(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {})
    } catch (error) {
      fail(`Playwright is here but its browser did not start. Run "npx playwright install chromium", or set BROWSER_PATH to a Chromium.\n${String(error).split('\n')[0]}`)
    }
  }
  fail(`no Playwright found from ${root}. Install it there ("npm i -D playwright"), or pass --root <a project that has it>.`)
}

const told = new Set()
/** Said beside the result, once: what was measured is another page than the one asked for. */
export function sayIfElsewhere(asked, opened) {
  const plain = (address) => { const { host, pathname, protocol } = new URL(address); return `${protocol}//${host}${pathname.replace(/\/$/u, '')}` }
  if (plain(asked) === plain(opened) || told.has(asked)) return
  told.add(asked)
  console.error(`NOT THE PAGE ASKED FOR: ${asked} led to ${opened}, and that is what was measured. If it is a sign-in page, give --state <a Playwright storage state>.`)
}

/** Opened, its fonts in, and its movement over. */
export async function settle(page, url, wait) {
  let answer
  try { answer = await page.goto(url, { waitUntil: 'load', timeout: 45_000 }) } catch (error) { fail(`${url} did not open: ${String(error.message).split('\n')[0]}`) }
  if (answer !== null && answer.status() >= 400) fail(`${url} answered ${answer.status()}`)
  if (wait !== undefined) await page.locator(wait).first().waitFor({ timeout: 20_000 })
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  // Lists that load as they are scrolled to belong to the page too.
  await page.evaluate(async () => {
    for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 20_000); y += innerHeight) { scrollTo(0, y); await new Promise((done) => setTimeout(done, 40)) }
    scrollTo(0, 0)
  })
  // Some send people on only once they have asked who is there.
  await page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => undefined)
  await page.waitForTimeout(250)
  sayIfElsewhere(url, page.url())
}
