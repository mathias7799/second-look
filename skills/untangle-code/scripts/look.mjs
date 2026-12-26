#!/usr/bin/env node
/* A second look at a whole repository, on one page: the few findings from each skill that are most likely to be real.
 *   node look.mjs [--root <project>] [--json]
 * Runs the tools of this skill and of its sister skills that are installed beside it, those that only read: no test is run,
 * no page is opened, nothing is written and nothing is sent. It says what it did not look at. What it prints is where to
 * start reading, and not a verdict: every line has to be opened before it is reported. */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from './shared.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['json'], values: ['root'] })
const root = resolve(args.root ?? '.')
const skills = dirname(dirname(dirname(fileURLToPath(import.meta.url))))
const tool = (skill, name) => join(skills, skill, 'scripts', `${name}.mjs`)
const JOBS = [
  ['untangle-code', 'twins'], ['untangle-code', 'map'], ['untangle-code', 'hot', '--since', '1 year ago'],
  ['prove-tests', 'audit'], ['build-or-depend', 'weigh', '--dev'], ['ui-coherence', 'drift'], ['ui-coherence', 'words'], ['cut-slop', 'slop'],
]
const started = Date.now()
/** One tool, read as JSON. What went wrong is kept in its own words. */
const run = ([skill, name, ...more]) => new Promise((done) => {
  if (!existsSync(tool(skill, name))) return done({ skill, name, missing: true })
  const child = spawn(process.execPath, [tool(skill, name), '--root', root, '--json', ...more], { stdio: ['ignore', 'pipe', 'pipe'] })
  let out = '', err = ''
  child.stdout.on('data', (chunk) => { out += chunk })
  child.stderr.on('data', (chunk) => { err += chunk })
  const clock = setTimeout(() => child.kill(), 180_000)
  child.on('close', (status) => {
    clearTimeout(clock)
    try { done({ skill, name, data: JSON.parse(out) }) } catch { done({ skill, name, failed: (err.trim().split('\n').slice(0, 3).join(' ') || `stopped with ${status ?? 'a time limit of 3 minutes'}`).slice(0, 420) }) }
  })
})
// Three at a time: the machine may be somebody else's as well.
const results = new Map(), waiting = [...JOBS]
await Promise.all([0, 1, 2].map(async () => { for (let job = waiting.shift(); job !== undefined; job = waiting.shift()) results.set(job[1], await run(job)) }))
const got = (name) => results.get(name)?.data ?? null

const at = (one) => `${one.name} (${one.file}:${one.line})`
const sections = []
const section = (title, skill, names, lines, more) => {
  const unrun = names.map((name) => results.get(name)).filter((one) => one.data === undefined)
  const notes = unrun.map((one) => (one.missing ? `${one.name}: the skill ${one.skill} is not installed beside this one` : `${one.name} could not run: ${one.failed}`))
  sections.push({ title, skill, lines, notes, more, looked: unrun.length < names.length })
}

{ // Copies, shapes and loops
  const twins = got('twins'), map = got('map'), hot = got('hot'), lines = []
  if (twins !== null) {
    const slips = twins.drifted.filter(({ score }) => score >= 4)
    for (const pair of slips.slice(0, 3)) lines.push(`Copies that no longer agree: ${at(pair.a)} and ${at(pair.b)}. ${pair.why[0]}`)
    if (slips.length > 3) lines.push(`${slips.length - 3} more pairs of copies with signs of a slip, ${twins.drifted.length - slips.length} without`)
    for (const shape of twins.shapes.filter(({ odd }) => odd.length > 0).slice(0, 2)) lines.push(`One data shape in ${shape.places.length} places, and one of them lacks ${shape.odd.slice(0, 3).map(({ prop }) => prop).join(', ')}: ${at(shape.odd[0])}`)
    const exact = twins.functions.filter((one) => one.exact)
    if (exact.length > 0) lines.push(`${exact.length} functions copied whole, the largest ${exact[0].places.length}x ${exact[0].lines} lines: ${at(exact[0].places[0])}`)
    if (slips.length + exact.length + twins.shapes.length === 0) lines.push('No copied function and no shape declared twice was found')
  }
  if (map !== null) lines.push(map.loops.length + map.fileLoops.length === 0 ? 'No import loop' : `${map.loops.length} loops between parts, ${map.fileLoops.length} between files${map.fileLoops[0] ? `, such as ${map.fileLoops[0].round.slice(0, 3).join(' -> ')}` : ''}`)
  if (hot !== null) { const sore = hot.hot.filter(({ changes, mends }) => changes >= 8 && mends / changes >= 0.3).sort((a, b) => b.mends - a.mends)[0], hidden = hot.tied.filter(({ seen }) => !seen)
    if (sore) lines.push(`Mended most: ${sore.file}, ${sore.mends} of ${sore.changes} changes this year were mends`)
    if (hidden.length > 0) lines.push(`${hidden.length} pairs of files change together with nothing in the code to say why, such as ${hidden[0].a} and ${hidden[0].b}`) }
  section('Code that is written more than once', 'untangle-code', ['twins', 'map', 'hot'], lines, `node ${tool('untangle-code', 'twins')}`)
}
{ // Tests
  const audit = got('audit'), lines = []
  if (audit !== null) {
    const QUIET = new Set(['loop-only', 'weak-only', 'fixed-sleep', 'reads-source', 'not-run']), strong = audit.found.filter(({ rule }) => !QUIET.has(rule)), by = new Map()
    for (const one of strong) by.set(one.rule, [...(by.get(one.rule) ?? []), one])
    lines.push(`${audit.tests} tests in ${audit.files} files read, none run`)
    for (const [rule, list] of [...by].sort((a, b) => a[1].length - b[1].length).slice(0, 4)) lines.push(`${list.length} that may pass without checking (${rule}), such as ${list[0].file}:${list[0].line} ${list[0].title.slice(0, 80)}`)
    if (strong.length === 0 && audit.tests > 0) lines.push('None was found that passes without checking. Whether they notice a broken line is not known before prove.mjs is run on the code that matters')
    const skipped = audit.found.filter(({ rule }) => rule === 'not-run').length, sleeps = audit.found.filter(({ rule }) => rule === 'fixed-sleep').length
    if (skipped + sleeps > 0) lines.push(`${skipped} skipped or held back, ${sleeps} that wait for time and not for the thing`)
  }
  section('Tests that cannot fail', 'prove-tests', ['audit'], lines, `node ${tool('prove-tests', 'audit')}; then prove.mjs on the code a mistake would cost most in`)
}
{ // What nobody needs
  const slop = got('slop'), lines = []
  if (slop !== null) {
    const of = (...kinds) => slop.found.filter(({ kind }) => kinds.includes(kind)).sort((a, b) => (b.end - b.line) - (a.end - a.line)), long = (list) => list.reduce((sum, { line, end }) => sum + end - line + 1, 0)
    for (const [list, said] of [
      [of('never-named', 'only-tests', 'never-said', 'never-worn'), 'names, texts and styles that nothing asks for'],
      [of('never-given', 'never-read', 'silenced'), 'options nobody gives or fields nobody reads'],
      [of('passed-on', 'another-name', 'only-calls'), 'places that only hand something on'],
      [of('told-long'), 'long comments in the past tense, about half of which can be cut to a line'],
    ]) if (list.length > 0) lines.push(`${list.length} ${said}, ${long(list)} lines, such as ${list[0].file}:${list[0].line} ${list[0].what.slice(0, 60)}`)
    if (lines.length === 0) lines.push('Nothing of what a tool can see. Rules told twice, layers nobody needs and tests that repeat take reading')
  }
  section('What nobody needs', 'cut-slop', ['slop'], lines, `node ${tool('cut-slop', 'slop')}`)
}
{ // Packages
  const weigh = got('weigh'), lines = []
  if (weigh !== null) {
    const idle = weigh.dependencies.filter((row) => row.files.length + row.testFiles + row.neededBy.length + row.elsewhere.length + row.mentions.length === 0)
    const trap = weigh.dependencies.filter((row) => row.files.length === 0 && row.neededBy.length > 0), platform = weigh.dependencies.filter((row) => row.platform !== null)
    lines.push(`${weigh.dependencies.length} dependencies weighed, tools included`)
    if (idle.length > 0) lines.push(`${idle.length} with no use found: ${idle.slice(0, 6).map(({ name }) => name).join(', ')}. Search each by name before it goes`)
    if (trap.length > 0) lines.push(`${trap.length} that look unused and are needed by another package: ${trap.slice(0, 4).map(({ name }) => name).join(', ')}`)
    for (const { job, packages } of weigh.twice.slice(0, 3)) lines.push(`Two for one job, ${job}: ${packages.map(({ name, files }) => `${name} in ${files} files`).join(', ')}`)
    if (platform.length > 0) lines.push(`The platform has by now what ${platform.slice(0, 4).map(({ name }) => name).join(', ')} ${platform.length === 1 ? 'is' : 'are'} for`)
    if (weigh.borrowed.length > 0) lines.push(`${weigh.borrowed.length} used where no package.json asks for them, such as ${weigh.borrowed[0].name} in ${weigh.borrowed[0].where}`)
  }
  section('Packages', 'build-or-depend', ['weigh'], lines, `node ${tool('build-or-depend', 'weigh')} --dev`)
}
{ // Interface
  const drift = got('drift'), words = got('words'), lines = []
  if (drift !== null && drift.files > 0) {
    if (drift.missing.length > 0) lines.push(`${drift.missing.length} colour names used in classes that the project does not declare, so nothing may be drawn: ${drift.missing.slice(0, 3).map(({ classes, places }) => `${classes[0]} (${places[0]})`).join(', ')}`)
    const written = drift.colours.filter(({ token, apart }) => token !== undefined && apart === 0)
    if (written.length > 0) lines.push(`${written.length} colours written out though a token has them, such as ${written[0].value} at ${written[0].places[0]}`)
    if (drift.twins.length > 0) lines.push(`${drift.twins.length} pairs of colours too close to tell apart`)
  }
  if (words !== null && words.texts > 0) {
    for (const pair of words.nearly.slice(0, 2)) lines.push(`Two names that are nearly one: ${pair.map(({ word, count, places }) => `"${word}" ${count}x (${places[0]})`).join(' and ')}`)
    if (words.alone.length > 0) lines.push(`${words.alone.length} kinds of label where one begins with another word than the rest, such as "${words.alone[0].others[0].text}" (${words.alone[0].others[0].place}) among ${words.alone[0].times} that begin with "${words.alone[0].usual}"`)
    if (words.spelled.length > 0) lines.push(`${words.spelled.length} words written several ways, such as ${words.spelled[0].ways.map(({ form, count }) => `"${form}" ${count}x`).join(' and ')}`)
    if (words.mixed.length > 0) lines.push(`${words.mixed.length} ideas with several words, such as ${words.mixed[0].used.slice(0, 3).map(({ word, count }) => `"${word}" ${count}x`).join(', ')}`)
  }
  section('The interface, from the code only', 'ui-coherence', ['drift', 'words'], lines, `node ${tool('ui-coherence', 'drift')}; with the pages running, fit.mjs and hands.mjs`)
}

const seconds = Math.round((Date.now() - started) / 1000)
const unseen = ['No test was run and no code was broken to try the tests (prove-tests: prove.mjs, flake.mjs).', 'No page was opened: widths, contrast, focus and movement are unknown (ui-coherence: fit.mjs, hands.mjs, sheet.mjs).', 'No branch was joined (agent-crew: train.mjs, kept.mjs).', 'Rules of the product kept in one place and forgotten in another: no tool sees those. Read for them.']
if (args.json) console.log(JSON.stringify({ root, seconds, sections, notLookedAt: unseen }, null, 1))
else {
  console.log(`# A second look at ${root}\nRead only, ${seconds} s. Each line is a place to start reading, not a finding yet: open it, and report what you saw there.\n`)
  for (const { title, skill, lines, notes, more, looked } of sections) console.log(`## ${title} (${skill})\n${[...lines.map((line) => `- ${line}`), ...notes.map((note) => `- NOT LOOKED AT, ${note}`)].join('\n')}${looked ? `\nAll of it: ${more}` : ''}\n`)
  console.log(`## Not looked at\n${unseen.map((line) => `- ${line}`).join('\n')}`)
}
