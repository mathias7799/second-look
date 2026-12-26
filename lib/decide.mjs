/* keep and open: the two things only a person can say. */
import { KINDS } from './kinds.mjs'
import { openMemory } from './memory.mjs'
import { place, take } from './look.mjs'
import { find } from './show.mjs'

export default async function decide({ command, words, root, version }) {
  const ids = words.filter((word) => /^[\da-f]{5}$/u.test(word)), why = words.filter((word) => !ids.includes(word)).join(' ').trim()
  if (ids.length === 0) { console.error(`Which one? second-look ${command} <id>${command === 'keep' ? ' "why"' : ''}`); process.exit(2) }
  const { open, kept, folded, memory: first, keepFor, shownBefore } = await take(root, { version }), all = [...open, ...folded, ...kept]
  first.remember({ ...keepFor, shown: shownBefore })
  for (const id of ids) {
    const one = find(all, id), memory = openMemory(root)
    if (command === 'open') { memory.undo(one); console.log(`${id} is open again: ${place(one)}`); continue }
    memory.keep(one, why)
    console.log(`Kept: ${place(one)} ${one.what.slice(0, 90)}\n  Not shown again until that code changes.${KINDS[one.kind].fault && why === '' ? ' This kind is often a mistake: a word on why helps whoever comes next.' : ''}`)
    const after = openMemory(root), fold = after.folded(one)
    if (fold !== null && memory.folded(one) === null) console.log(`  Learned: "${KINDS[one.kind].title}" is folded away from now on (${fold}). second-look learned shows how to undo it.`)
  }
  if (command === 'keep' && !first.shared) console.log('  Kept for this machine. second-look start puts it into the project, for everybody.')
  // The same reason three times is a rule nobody wrote down.
  const memory = openMemory(root), said = why.toLowerCase(), same = said === '' ? [] : [...memory.latest.values()].filter((one) => one.verdict === 'kept' && one.why?.toLowerCase() === said)
  if (same.length >= 3 && !memory.rules.toLowerCase().includes(said)) console.log(`\n"${why}" was the reason ${same.length} times. Write it as a rule in .second-look/rules.md, and everybody's agent reads it before it starts.`)
}
