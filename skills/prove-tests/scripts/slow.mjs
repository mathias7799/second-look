#!/usr/bin/env node
/* Where the time goes, from a report the test runner writes:
 *   npx vitest run --reporter=json --outputFile=report.json ; npx jest --json --outputFile=report.json
 *   npx playwright test --reporter=json > report.json
 *   node slow.mjs report.json [--top 15] */
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { fail, parseArgs, whole } from './shared.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['json'], values: ['top'] })
if (args._[0] === undefined) fail('give the JSON report', { help: true })
let report
try { report = JSON.parse(readFileSync(args._[0], 'utf8')) } catch (error) { fail(`${args._[0]} cannot be read as a report: ${error.message}`) }
if (Array.isArray(report.suites) && report.testResults === undefined) report = fromPlaywright(report)
if (!Array.isArray(report.testResults)) fail('that is no JSON report of vitest, jest or Playwright')
/** Playwright's nested suites as one list of files. */
function fromPlaywright({ suites }) {
  const files = new Map()
  const walk = (suite, names) => {
    for (const { title, file, tests } of suite.specs ?? []) for (const test of tests) {
      const at = files.get(file) ?? { name: file, assertionResults: [] }
      at.assertionResults.push({ fullName: [...names, title, test.projectName].filter(Boolean).join(' > '), duration: test.results.reduce((sum, { duration }) => sum + duration, 0) })
      files.set(file, at)
    }
    for (const inner of suite.suites ?? []) walk(inner, [...names, inner.title])
  }
  for (const suite of suites) walk(suite, [])
  return { testResults: [...files.values()] }
}
/** From here when the files lie here, else from the folder they share. */
const shared = report.testResults.map(({ name }) => (name ?? '').split('/').slice(0, -1)).reduce((one, other) => one.slice(0, one.findIndex((part, i) => part !== other[i]) === -1 ? one.length : one.findIndex((part, i) => part !== other[i])))
const shown = (name) => { const from = relative(process.cwd(), name); return from.startsWith('..') ? name.slice(shared.join('/').length + 1) : from }
const files = report.testResults.map((file) => {
  const tests = (file.assertionResults ?? []).map((test) => ({ name: test.fullName ?? test.title, ms: test.duration ?? 0 }))
  const wall = Math.max(0, (file.endTime ?? 0) - (file.startTime ?? 0)) || (file.perfStats?.runtime ?? 0) || (file.assertionResults ?? []).reduce((sum, { duration }) => sum + (duration ?? 0), 0)
  const inTests = tests.reduce((sum, { ms }) => sum + ms, 0)
  return { file: shown(file.name ?? ''), wall, inTests, outside: Math.max(0, wall - inTests), tests }
}).sort((a, b) => b.wall - a.wall)
const sum = (of) => files.reduce((total, file) => total + of(file), 0)
const top = whole(args, 'top', 15)
const all = sum(({ wall }) => wall)
const outside = sum((file) => file.outside)
const slowest = files.flatMap(({ file, tests }) => tests.map((test) => ({ file, ...test }))).sort((a, b) => b.ms - a.ms).slice(0, top)
if (args.json) console.log(JSON.stringify({ all, outside, files: files.slice(0, top), slowest }, null, 1))
else {
  const s = (ms) => `${(ms / 1_000).toFixed(1)} s`
  let half = 0, count = 0
  for (const { wall } of files) { if (half >= all / 2) break; half += wall; count += 1 }
  console.log(`${files.length} files, ${s(all)} added up. Half of it is in ${count} file${count === 1 ? '' : 's'}. ${outside > all * 0.05 ? ` ${s(outside)} of it is outside the tests: set-up and hooks.` : ''}\n`)
  console.log('Longest files, by what the report counts:')
  for (const { file, wall, outside, tests } of files.slice(0, top)) console.log(`- ${s(wall)} ${file} (${tests.length} tests${outside > wall * 0.05 ? `, ${s(outside)} in hooks` : ''})`)
  // vitest writes no word of what it takes to load a file, and that is often the most of it.
  const began = report.startTime, ended = Math.max(...report.testResults.map(({ endTime }) => endTime ?? 0))
  if (began > 0 && ended - began > 1_500 && ended - began > files[0].wall * 1.5) console.log(`\nFrom start to end it took ${s(ended - began)}. The report does not count loading and transforming the files: vitest prints that as "import" and "transform" in its last lines. If those are large, look at what the test files import.`)
  console.log('\nSlowest tests:')
  for (const { file, name, ms } of slowest) console.log(`- ${s(ms)} ${name} (${file})`)
}
