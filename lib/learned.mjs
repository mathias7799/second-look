/* What this project has taught the tool. Nothing here is hidden, and all of it can be undone. */
import { KINDS } from './kinds.mjs'
import { bold, dim } from './look.mjs'
import { openMemory } from './memory.mjs'

export default function learned({ options, root }) {
  const memory = openMemory(root), here = memory.here(), latest = [...memory.latest.values()], kept = latest.filter(({ verdict }) => verdict === 'kept' || verdict === 'back')
  if (options.json) { console.log(JSON.stringify({ kinds: Object.fromEntries(here), kept, rules: memory.rules }, null, 1)); return }
  if (latest.length === 0 && memory.rules.trim() === '') { console.log('Nothing yet. It learns when a finding it showed is fixed, which it notices by itself, and when you say second-look keep <id> "why".'); return }
  const bar = (share) => `${'#'.repeat(Math.round(share * 10))}${'.'.repeat(10 - Math.round(share * 10))}`
  if (here.size > 0) console.log(`${bold('How often a finding was worth it here')}\n${[...here].map(([kind, { done, kept: left }]) => ({ kind, done, left, odds: memory.odds(kind) })).sort((a, b) => b.odds - a.odds).map(({ kind, done, left, odds }) => `  ${bar(odds)}  ${KINDS[kind]?.title ?? kind}: ${done} fixed, ${left} kept${KINDS[kind]?.fault ? dim('  (never folded away)') : memory.folded({ kind, file: '' })?.startsWith('kept') ? dim('  (folded away)') : ''}`).join('\n')}`)
  const places = [...memory.folders()].filter(([key, { done, kept: left }]) => done === 0 && left >= 3 && !KINDS[key.split(' ')[0]]?.fault)
  if (places.length > 0) console.log(`\n${bold('Folded away in one folder')}\n${places.map(([key, { kept: left }]) => { const [kind, ...folder] = key.split(' '); return `  ${folder.join(' ')}: ${KINDS[kind]?.title ?? kind}, kept ${left} of ${left}` }).join('\n')}`)
  if (kept.length > 0) console.log(`\n${bold('Left alone')}\n${kept.slice(-25).map(({ id, file, what, why, verdict, on }) => `  ${id}  ${file}  ${what.slice(0, 70)}\n         ${dim(`${on}, ${verdict === 'back' ? 'taken out once and put back' : why ?? 'no reason given'}`)}`).join('\n')}${kept.length > 25 ? `\n  and ${kept.length - 25} older (--json)` : ''}`)
  if (memory.rules.trim() !== '') console.log(`\n${bold('Rules')}\n${memory.rules.trim().split('\n').map((line) => `  ${line}`).join('\n')}`)
  console.log(dim(`\nsecond-look open <id> takes a decision back. All of it lies in ${memory.dir.slice(root.length + 1)}/ and is yours to edit.`))
}
