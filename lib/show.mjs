/* One finding with its code, or all of a kind. */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { KINDS } from './kinds.mjs'
import { bold, dim, place, shownAs, take, warm } from './look.mjs'

export function find(list, id) { const one = list.find((other) => other.id === id); if (one === undefined) { console.error(`There is no finding ${id} now. It may be fixed, or the code has moved: run second-look again.`); process.exit(2) } return one }

export default async function show({ words, options, root, version }) {
  const wanted = words[0]
  if (wanted === undefined) { console.error('Show what? second-look show <id | kind>'); process.exit(2) }
  const { memory, open, kept, folded, keepFor, shownBefore } = await take(root, { version }), all = [...open, ...folded, ...kept]
  const seen = (list) => memory.remember({ ...keepFor, shown: [...new Map([...shownBefore, ...list.map(shownAs)].map((one) => [one.id, one])).values()] })
  if (KINDS[wanted] !== undefined) {
    const list = all.filter(({ kind }) => kind === wanted)
    seen(list)
    if (options.json) { console.log(JSON.stringify(list, null, 1)); return }
    console.log(`${bold(KINDS[wanted].title)}: ${list.length}\n${dim(`${KINDS[wanted].ask} [${KINDS[wanted].skill}]`)}\n${list.map((one) => `  ${warm(one.id)}  ${place(one)}  ${one.what.slice(0, 180)}${one.decision ? dim(`  kept${one.decision.why ? `: ${one.decision.why}` : ''}`) : ''}`).join('\n')}`)
    return
  }
  const one = find(all, wanted)
  seen([one])
  if (options.json) { console.log(JSON.stringify(one, null, 1)); return }
  console.log(`${warm(one.id)}  ${bold(KINDS[one.kind].title)}\n${place(one)}\n${one.what}\n${KINDS[one.kind].ask} [${KINDS[one.kind].skill}]${one.decision ? `\nKept on ${one.decision.on}${one.decision.why ? `: ${one.decision.why}` : ''}` : ''}`)
  const path = join(root, one.file)
  if (existsSync(path) && !one.kind.startsWith('package-')) { const rows = readFileSync(path, 'utf8').split('\n'), from = Math.max(1, one.line - 2), to = Math.min(rows.length, Math.min(one.end, one.line + 30) + 2); console.log(`\n${rows.slice(from - 1, to).map((row, i) => `${dim(String(from + i).padStart(5))}  ${row.slice(0, 160)}`).join('\n')}`) }
}
