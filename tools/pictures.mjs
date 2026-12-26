/* Draws the pictures of the README from what the command really prints about the example shop, so they cannot go out of date unseen. */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const home = dirname(dirname(fileURLToPath(import.meta.url))), work = mkdtempSync(join(tmpdir(), 'second-look-')), shop = join(work, 'corner-shop')
cpSync(join(home, 'tests', 'shop'), shop, { recursive: true })
const run = (command, ...words) => spawnSync(command, words, { cwd: shop, encoding: 'utf8', env: { ...process.env, SECOND_LOOK_HOME: join(work, 'home'), NO_COLOR: '1' } }).stdout
const look = (...words) => run(process.execPath, join(home, 'second-look.mjs'), ...words).trimEnd()
run('git', 'init', '-q', '.'); run('git', 'add', '-A'); run('git', '-c', 'user.name=shop', '-c', 'user.email=shop@example.com', 'commit', '-qm', 'Shop')

const safe = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const TITLES = /^(\s+)([\da-f]{5})(\s\s)(.*)$/u
function draw(name, command, text, about) {
  const rows = text.split('\n').flatMap((row) => { const out = [], pad = /^\s*/u.exec(row)[0]; let left = row; while (left.length > 104) { const cut = left.lastIndexOf(' ', 104); out.push(left.slice(0, cut)); left = pad + left.slice(cut + 1) } out.push(left); return out })
  const height = 78 + (rows.length + 2) * 20, line = (row, i) => {
    const y = 78 + (i + 2) * 20, find = TITLES.exec(row)
    if (find) return `<text x="24" y="${y}" xml:space="preserve">${find[1]}<tspan fill="#f2a65a">${find[2]}</tspan>${find[3]}<tspan fill="#fff" font-weight="700">${safe(find[4])}</tspan></text>`
    const quiet = /^\s{9}.*\]$|^\d+ s, read only|^Intentional|second-look keep/u.test(row), head = /^(?:Second look|Open these|And$|How often|Left alone|Folded)/u.test(row)
    return row === '' ? '' : `<text x="24" y="${y}" xml:space="preserve" fill="${head ? '#fff' : quiet ? '#8f8a99' : '#d8d4e0'}"${head ? ' font-weight="700"' : ''}>${safe(row)}</text>`
  }
  writeFileSync(join(home, 'docs', `${name}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 920 ${height}" role="img" aria-label="${safe(about)}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="13.5" fill="#d8d4e0"><rect width="920" height="${height}" rx="12" fill="#1d1a24"/><circle cx="28" cy="26" r="6" fill="#4a4456"/><circle cx="48" cy="26" r="6" fill="#4a4456"/><circle cx="68" cy="26" r="6" fill="#4a4456"/><text x="24" y="78"><tspan fill="#8f8a99">$ </tspan><tspan fill="#fff">${safe(command)}</tspan></text>${rows.map(line).join('')}</svg>\n`)
}
const first = look(), cut = first.split('\n').slice(0, first.split('\n').findIndex((row) => row.includes('c4e13') || row.includes('Code nothing asks for'))).join('\n').trimEnd()
draw('look', 'second-look', cut, 'The command names three places in a small shop: a colour that does not exist, a price rule that one of two copies lacks, and a style nothing uses')
// Somebody mends the colour and the copy, and keeps a style.
const { readFileSync } = await import('node:fs')
const mend = (file, from, to) => writeFileSync(join(shop, file), readFileSync(join(shop, file), 'utf8').replace(from, to))
mend('src/ui/basket.tsx', 'text-dangr', 'text-danger')
mend('src/ui/basket.tsx', /function basketTotal[\s\S]*?\n\}\n/u, "import { basketTotal } from '../server/price'\n")
const id = /([\da-f]{5}) {2}A style nothing uses/u.exec(first)[1]
look('keep', id, 'the sale team sets this in the shop editor')
look()
draw('learned', 'second-look learned', look('learned').split('\n').slice(0, -2).join('\n'), 'What the project has taught it: how often each kind was worth it, and what is left alone and why')
rmSync(work, { recursive: true })
