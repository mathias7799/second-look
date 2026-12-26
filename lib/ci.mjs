/* On a pull request: a page in the run, a mark on each line, and a failed check only for the kinds a team chose. */
import { appendFileSync } from 'node:fs'
import { KINDS } from './kinds.mjs'
import { baseOf, firstOf, place, take } from './look.mjs'

const cell = (text) => text.replaceAll('|', '\\|').replaceAll('\n', ' ').replaceAll('<', '&lt;')
const plain = (text) => text.replaceAll('%', '%25').replaceAll('\r', '').replaceAll('\n', '%0A')
const value = (text) => plain(String(text)).replaceAll(':', '%3A').replaceAll(',', '%2C')

export default async function ci({ words, options, root, version }) {
  const target = process.env.GITHUB_BASE_REF, base = baseOf(root, words[0] ?? options.base ?? (target ? `origin/${target}` : undefined))
  const { memory, open, kept, folded, problems } = await take(root, { base, version }), first = firstOf(open, 10)
  const stop = open.filter(({ kind }) => memory.settings.failOn.includes(kind))
  const page = [
    `## A second look at what this branch wrote`, '',
    open.length === 0 ? 'Nothing to open.' : `${open.length} ${open.length === 1 ? 'place' : 'places'} worth opening. Not verdicts: open each, fix it, or run \`second-look keep <id> "why"\`.`, '',
    ...(first.length === 0 ? [] : ['| | Where | What | Ask |', '|---|---|---|---|', ...first.map((one) => `| \`${one.id}\` | \`${cell(place(one))}\` | **${KINDS[one.kind].title}**: ${cell(one.what.slice(0, 200))} | ${cell(KINDS[one.kind].ask)} |`), '']),
    ...(open.length > first.length ? [`And ${open.length - first.length} more: \`second-look branch --all\`.`, ''] : []),
    ...(kept.length + folded.length > 0 ? [`${kept.length + folded.length} left out, because this project keeps them.`, ''] : []),
    ...problems.map(({ name, problem }) => `Not looked at (${name}): ${cell(problem)}`),
  ].join('\n')
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${page}\n`)
  if (process.env.GITHUB_ACTIONS) for (const one of first) console.log(`::${stop.includes(one) ? 'error' : 'notice'} file=${value(one.file)},line=${one.line},endLine=${Math.max(one.line, one.end)},title=${value(KINDS[one.kind].title)}::${plain(`${one.what.slice(0, 300)}\n${KINDS[one.kind].ask}`)}`)
  else console.log(options.json ? JSON.stringify({ base, first, open, stop: stop.map(({ id }) => id) }, null, 1) : page)
  if (stop.length > 0) { console.error(`${stop.length} of a kind this project does not let through (settings.json, failOn): ${stop.map(({ id }) => id).join(', ')}`); process.exitCode = 1 }
}
