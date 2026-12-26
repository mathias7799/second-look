/* Runs the tools of the skills, reading only, and makes one list of what they found. */
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const home = dirname(dirname(fileURLToPath(import.meta.url)))
/** How the command is called here, when its short name alone would not be found: through npx, or by its path. */
export const byPath = process.env.npm_command === 'exec' ? 'npx github:mathias7799/second-look' : process.argv[1]?.endsWith('.mjs') ? `node "${join(home, 'second-look.mjs')}"` : null
export const git = (root, ...words) => { const r = spawnSync('git', ['-C', root, '-c', 'core.quotepath=off', ...words], { encoding: 'utf8', maxBuffer: 1 << 28 }); return r.status === 0 ? r.stdout : null }

const TOOLS = {
  twins: ['untangle-code', 'twins'], map: ['untangle-code', 'map'], audit: ['prove-tests', 'audit'], weigh: ['build-or-depend', 'weigh', '--dev'],
  drift: ['ui-coherence', 'drift'], words: ['ui-coherence', 'words'], slop: ['cut-slop', 'slop'],
}
/** These can look at a branch alone; from the others the lines of the branch are picked out afterwards. */
const TAKES_DIFF = new Set(['twins', 'audit', 'slop'])

function run(name, root, base) {
  const [skill, tool, ...more] = TOOLS[name], path = join(home, 'skills', skill, 'scripts', `${tool}.mjs`)
  return new Promise((done) => {
    if (!existsSync(path)) return done({ name, problem: `the skill ${skill} is not here` })
    const child = spawn(process.execPath, [path, '--root', root, '--json', ...more, ...(base && TAKES_DIFF.has(name) ? ['--diff', base] : [])], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = '', err = ''
    child.stdout.on('data', (chunk) => { out += chunk })
    child.stderr.on('data', (chunk) => { err += chunk })
    const clock = setTimeout(() => child.kill(), 180_000)
    child.on('close', (status) => {
      clearTimeout(clock)
      try { done({ name, data: JSON.parse(out) }) } catch { if (status === 0 && base) done({ name, data: null }); else done({ name, problem: (err.trim().split('\n').slice(0, 2).join(' ') || `stopped with ${status ?? 'a time limit of 3 minutes'}`).slice(0, 300) }) }
    })
  })
}

const placed = (place) => { const cut = /^(.*?):(\d+)/u.exec(place); return cut ? { file: cut[1], line: Number(cut[2]) } : { file: place, line: 1 } }
/** Rules of audit.mjs that only ask for a glance. */
const QUIET = new Set(['loop-only', 'weak-only', 'fixed-sleep', 'reads-source', 'not-run'])

/** Every finding as { kind, file, line, end, what, name, weight }. `name` holds no numbers that move, so it stays the same finding tomorrow. */
const READ = {
  slop: ({ found }) => found.map(({ kind, file, line, end, what }) => ({ kind, file, line, end, what, name: kind === 'told-long' || kind === 'told-change' || kind === 'essay' || kind === 'nobody-home' ? what.replace(/^\d+ lines: /u, '') : what.replace(/; named \d+x elsewhere|, also .*$/gu, ''), weight: Math.min(2, 1 + (end - line) / 60) })),
  twins: ({ drifted, functions, shapes }, base, fresh) => [
    // On a branch the side that was written now is the one to open, and a pair with no new line in it is not ours.
    ...drifted.map((pair) => (base && !fresh(pair.a) && fresh(pair.b) ? { ...pair, a: pair.b, b: pair.a } : pair)).filter(({ a }) => fresh(a)).map(({ a, b, why, score }) => ({ kind: 'copies-apart', file: a.file, line: a.line, end: a.end, also: `${b.file}:${b.line}`, what: `${a.name} and ${b.name} (${b.file}:${b.line})${why[0] ? `. ${why[0]}` : ''}`, name: `${a.name} ${b.file} ${b.name}`, weight: score >= 4 ? 2 : score > 0 ? 1 : 0.4 })),
    ...functions.filter(({ exact, lines }) => exact && (base || lines >= 4)).map(({ places, lines }) => ({ lines, places: [...places].sort((x, y) => Number(fresh(span(y, lines))) - Number(fresh(span(x, lines)))) })).filter(({ places, lines }) => fresh(span(places[0], lines))).map(({ places, lines }) => ({ kind: 'copied-whole', ...at(places[0]), what: base ? `${places[0].name} is what ${places[1].name} does already (${places[1].file}:${places[1].line})` : `${places[0].name}, ${lines} lines, also ${places.slice(1, 4).map(({ file, line }) => `${file}:${line}`).join(', ')}`, name: `${places[0].name} ${places.slice(1).map(({ file }) => file).join(' ')}`, weight: base ? 1.5 : Math.min(2, lines * (places.length - 1) / 20) })),
    ...shapes.filter(({ odd }) => odd.length > 0).map(({ odd, places }) => ({ kind: 'shape-lacks', ...at(odd[0]), what: `${odd[0].name} lacks ${odd.slice(0, 4).map(({ prop }) => prop).join(', ')}, which ${places.length - 1} others like it have, such as ${places.find(({ name, file }) => name !== odd[0].name || file !== odd[0].file)?.file ?? places[0].file}`, name: `${odd[0].name} ${odd.map(({ prop }) => prop).join(' ')}`, weight: 1 })),
  ],
  map: ({ loops, fileLoops }) => [...loops, ...fileLoops].filter(({ round }) => round?.length > 0).map(({ round }) => ({ kind: 'import-loop', file: round[0], line: 1, end: 1, what: round.slice(0, 5).join(' -> '), name: [...round].sort().join(' '), weight: 1 })),
  audit: ({ found }) => found.filter(({ rule }) => !QUIET.has(rule)).map(({ rule, file, line, title }) => ({ kind: 'hollow-test', file, line, end: line, what: `${title.slice(0, 90)} (${rule})`, name: `${rule} ${title}`, weight: 1 })),
  weigh: ({ dependencies, twice, borrowed }) => [
    // Who needs whom is only known where the packages are installed.
    ...(dependencies.some(({ version }) => version) ? dependencies : []).filter((row) => row.files.length + row.testFiles + row.neededBy.length + row.elsewhere.length + row.mentions.length === 0).map(({ name }) => ({ kind: 'package-unused', file: 'package.json', line: 1, end: 1, what: name, name, weight: 1 })),
    ...twice.map(({ job, packages }) => ({ kind: 'package-twice', file: 'package.json', line: 1, end: 1, what: `${job}: ${packages.map(({ name, files }) => `${name} in ${files} files`).join(', ')}`, name: packages.map(({ name }) => name).sort().join(' '), weight: 1.2 })),
    ...borrowed.map(({ name, where, file }) => ({ kind: 'package-borrowed', file, line: 1, end: 1, what: `${name}, in ${where}`, name: `${name} ${where}`, weight: 0.8 })),
  ],
  drift: ({ missing, colours, twins }) => [
    ...missing.map(({ name, classes, count, places }) => ({ kind: 'colour-missing', ...placed(places[0]), what: `${classes[0]}, ${count}x`, name, weight: 1.5, places })),
    ...colours.filter(({ token, apart }) => token !== undefined && apart === 0).map(({ value, token, places }) => ({ kind: 'colour-written', ...placed(places[0]), what: `${value} is ${token}`, name: value, weight: 0.8, places })),
    ...twins.map((pair) => { const [a, b] = Array.isArray(pair) ? pair : [pair.a, pair.b]; return { kind: 'colour-nearly', ...placed(a?.places?.[0] ?? a?.place ?? ''), what: `${a?.value ?? a?.name} and ${b?.value ?? b?.name}`, name: `${a?.value ?? a?.name} ${b?.value ?? b?.name}`, weight: 0.7 } }).filter(({ file }) => file !== ''),
  ],
  words: ({ nearly, alone, mixed }) => [
    ...nearly.map((pair) => ({ kind: 'name-nearly', ...placed(pair.at(-1).places[0]), what: pair.map(({ word, count }) => `"${word}" ${count}x`).join(' and '), name: pair.map(({ word }) => word).join(' '), weight: 1.5 })),
    ...alone.flatMap(({ usual, times, others }) => others.map(({ text, place }) => ({ kind: 'label-odd', ...placed(place), what: `"${text}", where ${times} others begin with "${usual}"`, name: text, weight: 1 }))),
    ...mixed.map(({ idea, used }) => ({ kind: 'word-mixed', ...placed(used.at(-1).places[0]), what: `${idea}: ${used.slice(0, 4).map(({ word, count }) => `"${word}" ${count}x`).join(', ')}`, name: `${idea} ${used.map(({ word }) => word).join(' ')}`, weight: 0.6 })),
  ],
}
const span = ({ file, line }, lines) => ({ file, line, end: line + lines - 1 })
const at = ({ file, line, end }) => ({ file, line, end: end ?? line })

/** file -> the stretches of it written since the branch left <base>; null for a file git does not know yet. */
function written(root, base) {
  const start = git(root, 'merge-base', base, 'HEAD')?.trim() ?? base, lines = new Map()
  let file = null
  for (const row of (git(root, 'diff', '-U0', '--no-ext-diff', '--no-color', '--relative', start, '--') ?? '').split('\n')) {
    if (row.startsWith('+++ ')) { file = row.slice(4).replace(/^b\//u, '').replace(/\t$/u, ''); lines.set(file, []) }
    const hunk = file !== null && /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/u.exec(row)
    if (hunk && Number(hunk[2] ?? 1) > 0) lines.get(file).push([Number(hunk[1]), Number(hunk[1]) + Number(hunk[2] ?? 1) - 1])
  }
  for (const path of (git(root, 'ls-files', '--others', '--exclude-standard', '-z') ?? '').split('\0').filter(Boolean)) lines.set(path, null)
  return lines
}

const EVERYWHERE = new Set(['colour-missing', 'colour-written', 'colour-nearly', 'name-nearly', 'word-mixed', 'package-unused', 'package-twice', 'import-loop'])
const short = (text) => createHash('sha256').update(text).digest('hex')
/** What the code at a finding says, without its spaces: a decision to keep holds until this changes. */
const codeAt = (root, { file, line, end, kind }) => {
  if (kind.startsWith('package-') || EVERYWHERE.has(kind)) return ''
  try { return short(readFileSync(join(root, file), 'utf8').split('\n').slice(line - 1, end).join('\n').replaceAll(/\s+/gu, '')).slice(0, 10) } catch { return '' }
}

export async function collect(root, { base = null, tools = Object.keys(TOOLS) } = {}) {
  const waiting = tools.filter((name) => base === null || name !== 'map'), found = [], problems = [], ran = []
  const lines = base === null ? null : written(root, base)
  const fresh = ({ file, line, end }) => lines === null || (lines.has(file) && (lines.get(file) === null || lines.get(file).some(([from, to]) => from <= end && to >= line)))
  // Three at a time: the machine may be somebody else's as well.
  await Promise.all([0, 1, 2].map(async () => { for (let name = waiting.shift(); name !== undefined; name = waiting.shift()) {
    const { data, problem } = await run(name, root, base)
    if (data === undefined) { problems.push({ name, problem }); continue }
    ran.push(name)
    // Nothing of what it reads was changed on this branch.
    if (data === null) continue
    if (name === 'weigh' && base === null && data.dependencies.length > 0 && !data.dependencies.some(({ version }) => version)) problems.push({ name, problem: 'the packages are not installed here, so which of them nobody uses is not known' })
    for (const raw of READ[name](data, base, fresh)) {
      const { places, ...one } = { end: raw.line, ...raw }
      // The first place that is new, when a thing stands in several.
      const mine = TAKES_DIFF.has(name) ? one : places?.map((place) => ({ ...one, ...placed(place), end: placed(place).line })).find(fresh) ?? one
      if (!TAKES_DIFF.has(name) && !fresh(mine)) continue
      found.push({ ...mine, what: mine.what.replace(/[.\s]+$/u, ''), tool: name })
    }
  } }))
  const ids = new Map()
  for (const one of found) {
    // A colour or a word is the same finding wherever it stands first today.
    let id = short(`${one.kind}\0${EVERYWHERE.has(one.kind) ? '' : one.file}\0${one.name}`).slice(0, 5)
    while (ids.has(id)) id = short(`${id}+`).slice(0, 5)
    ids.set(id, one)
    one.id = id
    one.code = codeAt(root, one)
  }
  return { found, problems, ran }
}
