/* The whole of it as a person uses it, on the example shop. Every test has a shop and a settings folder of its own. */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const home = dirname(dirname(fileURLToPath(import.meta.url)))

function shop(t) {
  const work = mkdtempSync(join(tmpdir(), 'second look ')), dir = join(work, 'corner-shop'), env = { ...process.env, SECOND_LOOK_HOME: join(work, 'home'), NO_COLOR: '1' }
  delete env.npm_command; delete env.GITHUB_ACTIONS; delete env.GITHUB_STEP_SUMMARY; delete env.GITHUB_BASE_REF
  t.after(() => rmSync(work, { recursive: true, force: true }))
  cpSync(join(home, 'tests', 'shop'), dir, { recursive: true })
  const run = (command, words, more = {}) => spawnSync(command, words, { cwd: dir, encoding: 'utf8', env: { ...env, ...more.env }, input: more.input })
  const git = (...words) => run('git', ['-c', 'user.name=shop', '-c', 'user.email=shop@example.com', ...words]).stdout
  git('init', '-q', '-b', 'main', '.'); git('add', '-A'); git('commit', '-qm', 'Shop')
  const look = (...words) => run(process.execPath, [join(home, 'second-look.mjs'), ...words])
  const list = (...words) => JSON.parse(look(...words, '--json').stdout)
  const edit = (file, from, to) => { const path = join(dir, file), before = readFileSync(path, 'utf8'), after = before.replace(from, to); assert.notEqual(after, before, `nothing to change in ${file}`); writeFileSync(path, after) }
  const remind = (input = {}) => run(process.execPath, [join(home, 'lib', 'remind.mjs')], { input: JSON.stringify({ cwd: dir, ...input }) }).stdout
  return { dir, work, run, git, look, list, edit, remind, of: (kind, from = list()) => [...from.open, ...from.kept, ...from.folded].filter((one) => one.kind === kind) }
}
const DEAD = '\nexport function nobodyCallsThis(): number {\n  return 7\n}\n'

test('finds what is planted in the shop, and leaves no trace in it', (t) => {
  const { git, list, look } = shop(t), kinds = new Set(list().open.map(({ kind }) => kind))
  for (const kind of ['colour-missing', 'copies-apart', 'never-named', 'never-worn', 'hollow-test']) assert.ok(kinds.has(kind), `${kind} was not found`)
  assert.match(look().stdout, /has a check the other lacks: `if \(reduced < 0\) return 0`/u)
  assert.equal(git('status', '--porcelain'), '')
})

test('a fix is noticed without being told, and taking it back is noticed too', (t) => {
  const { edit, git, list, look, of } = shop(t)
  const [dead] = of('never-named')
  edit('src/server/price.ts', /\nexport function formatPriceOld[\s\S]*?\n\}\n/u, '')
  assert.deepEqual(list().lessons.done.map(({ id }) => id), [dead.id])
  assert.match(look('learned').stdout, /Code nothing asks for: 1 fixed, 0 kept/u)
  git('checkout', '-q', '--', '.')
  const again = list()
  assert.deepEqual(again.lessons.back.map(({ id }) => id), [dead.id])
  assert.ok(again.kept.some(({ id }) => id === dead.id), 'what was put back is not left alone')
})

test('a mistake that comes back is shown again, however often', (t) => {
  const { edit, git, of, list } = shop(t)
  const [colour] = of('colour-missing')
  edit('src/ui/basket.tsx', 'text-dangr', 'text-danger')
  assert.equal(list().lessons.done.length, 1)
  git('checkout', '-q', '--', '.')
  assert.ok(list().open.some(({ id, note }) => id === colour.id && /is back/u.test(note)))
})

test('what is kept stays away until its code changes, also when it moves', (t) => {
  const { edit, git, look, list, of } = shop(t)
  const [dead] = of('never-named')
  assert.match(look('keep', dead.id, 'the', 'till', 'calls it').stdout, /^Kept/u)
  assert.ok(!list().open.some(({ id }) => id === dead.id))
  git('mv', 'src/server/price.ts', 'src/server/prices.ts')
  assert.ok(!list().open.some(({ what }) => what.startsWith('formatPriceOld')), 'moving the file lost the decision')
  git('mv', 'src/server/prices.ts', 'src/server/price.ts')
  edit('src/server/price.ts', ' EUR', ' euro')
  assert.match(list().open.find(({ id }) => id === dead.id).note, /the code has changed since: "the till calls it"/u)
  look('keep', dead.id, 'still')
  look('open', dead.id)
  assert.ok(list().open.some(({ id }) => id === dead.id))
})

test('a kind that is always kept in a folder is folded away there', (t) => {
  const { dir, look, list } = shop(t)
  for (let i = 0; i < 5; i += 1) appendFileSync(join(dir, 'src/server/price.ts'), `\nexport function spare${i}(): number {\n  return ${i} + 1\n}\n`)
  const spares = list().open.filter(({ what }) => what.startsWith('spare'))
  assert.equal(spares.length, 5)
  const said = look('keep', ...spares.slice(0, 3).map(({ id }) => id), 'for the plugins').stdout
  assert.match(said, /is folded away from now on \(kept 3 of 3 in src\/server\)/u)
  assert.match(said, /was the reason 3 times/u)
  const after = list()
  assert.ok(after.folded.some(({ what }) => what === 'spare4'))
  // The habit is asked about: one folded finding a day is still shown.
  assert.match(look().stdout, /Still so\?/u)
})

test('what is likely a mistake is never folded away, even when all the others like it were kept', (t) => {
  const { dir, look, list, of } = shop(t)
  for (let i = 0; i < 8; i += 1) appendFileSync(join(dir, 'src/server/price.test.ts'), `\nit('hollow ${i}', () => {\n  try {\n    expect(basketTotal([], ${i})).toBe(0)\n  } catch {\n    // fine\n  }\n})\n`)
  const hollow = of('hollow-test')
  assert.equal(hollow.length, 9)
  look('keep', ...hollow.slice(0, 8).map(({ id }) => id), 'later')
  const after = list()
  assert.deepEqual(after.open.filter(({ kind }) => kind === 'hollow-test').map(({ id }) => id), [hollow[8].id])
  assert.ok(!after.folded.some(({ kind }) => kind === 'hollow-test'))
})

test('a branch answers for its own lines only', (t) => {
  const { dir, git, look, list } = shop(t)
  assert.match(look('branch').stdout, /Nothing to open in what this branch wrote/u)
  git('switch', '-qc', 'work')
  appendFileSync(join(dir, 'src/server/order.ts'), DEAD)
  git('commit', '-qam', 'Work')
  assert.deepEqual(list('branch').open.map(({ what }) => what), ['nobodyCallsThis'])
  assert.deepEqual(list('branch', 'main').open.length, 1)
  assert.equal(look('branch', 'nosuch').status, 2)
})

test('a pull request gets marks, and is stopped only by the kinds a team chose', (t) => {
  const { dir, work, git, look, run } = shop(t)
  look('start', '--github')
  assert.ok(existsSync(join(dir, '.github/workflows/second-look.yml')))
  git('add', '-A'); git('commit', '-qm', 'Set up'); git('switch', '-qc', 'work')
  appendFileSync(join(dir, 'src/server/order.ts'), DEAD)
  git('commit', '-qam', 'Work')
  const ci = () => run(process.execPath, [join(home, 'second-look.mjs'), 'ci', 'main'], { env: { GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: join(work, 'page.md') } })
  const calm = ci()
  assert.equal(calm.status, 0)
  assert.match(calm.stdout, /^::notice file=src\/server\/order\.ts,line=\d+/u)
  assert.match(readFileSync(join(work, 'page.md'), 'utf8'), /nobodyCallsThis/u)
  writeFileSync(join(dir, '.second-look/settings.json'), '{ "failOn": ["never-named"] }')
  const strict = ci()
  assert.equal(strict.status, 1)
  assert.match(strict.stdout, /^::error /u)
})

test('the reminder is off until asked for, speaks once and never keeps an agent from stopping twice', (t) => {
  const { dir, look, remind } = shop(t)
  appendFileSync(join(dir, 'src/server/order.ts'), DEAD)
  assert.equal(remind(), '')
  look('start')
  assert.equal(remind(), '')
  look('start', '--remind')
  assert.equal(remind({ stop_hook_active: true }), '')
  const said = JSON.parse(remind())
  assert.equal(said.decision, 'block')
  assert.match(said.reason, /nobodyCallsThis/u)
  assert.equal(remind(), '')
  assert.equal(spawnSync(process.execPath, [join(home, 'lib', 'remind.mjs')], { input: 'not json', encoding: 'utf8' }).status, 0)
})

test('decisions made before the set-up move into the project, and setting up twice loses nothing', (t) => {
  const { dir, look, list, of } = shop(t)
  const [dead] = of('never-named')
  look('keep', dead.id, 'why not')
  assert.ok(!existsSync(join(dir, '.second-look')))
  look('start', '--remind')
  assert.match(readFileSync(join(dir, '.second-look/decisions.jsonl'), 'utf8'), /why not/u)
  writeFileSync(join(dir, '.second-look/rules.md'), 'Prices are in cents.\n')
  look('start')
  assert.equal(readFileSync(join(dir, '.second-look/rules.md'), 'utf8'), 'Prices are in cents.\n')
  assert.equal(JSON.parse(readFileSync(join(dir, '.second-look/settings.json'), 'utf8')).remindAgent, true)
  assert.ok(list().kept.some(({ id }) => id === dead.id))
})

test('what is kept across projects is numbers alone, and can be switched off', (t) => {
  const { dir, work, look, of } = shop(t), own = join(work, 'home', 'learned.json')
  look('start')
  writeFileSync(join(dir, '.second-look/settings.json'), '{ "acrossProjects": false }')
  look('keep', of('never-named')[0].id, 'secret plan')
  assert.ok(!existsSync(own))
  writeFileSync(join(dir, '.second-look/settings.json'), '{}')
  look('keep', of('never-worn')[0].id, 'secret plan')
  assert.deepEqual(JSON.parse(readFileSync(own, 'utf8')), { 'never-worn': { done: 0, kept: 1 } })
})

test('works without git, in a folder below the root, and says what it does not know', (t) => {
  const { dir, look, run } = shop(t)
  assert.equal(JSON.parse(run(process.execPath, [join(home, 'second-look.mjs'), '--json', '--root', 'src/ui']).stdout).root.endsWith('corner-shop'), true)
  rmSync(join(dir, '.git'), { recursive: true })
  const plain = look()
  assert.equal(plain.status, 0, plain.stderr)
  assert.match(plain.stdout, /Open these first/u)
  assert.ok(!existsSync(join(dir, '.second-look')))
  assert.equal(look('branch').status, 2)
  assert.equal(look('keep').status, 2)
  assert.equal(look('keep', '00000', 'x').status, 2)
  assert.equal(look('--colour').status, 2)
})

test('files that several skills carry are the same in all of them', () => {
  const seen = new Map()
  for (const skill of readdirSync(join(home, 'skills'))) { const dir = join(home, 'skills', skill, 'scripts'); if (existsSync(dir)) for (const name of ['shared.mjs', 'code.mjs', 'copy.mjs', 'look.mjs']) if (existsSync(join(dir, name))) { const print = createHash('sha256').update(readFileSync(join(dir, name))).digest('hex'); assert.equal(seen.get(name) ?? print, print, `${skill}/${name} differs`); seen.set(name, print) } }
  assert.equal(seen.size, 4, 'not all of them were found')
})

test('it says how it can be called again', (t) => {
  const { look, run } = shop(t)
  assert.match(look().stdout, /second-look is short for: node "/u)
  assert.match(run(process.execPath, [join(home, 'second-look.mjs')], { env: { npm_command: 'exec' } }).stdout, /short for: npx github:/u)
})

test('the version is the same everywhere', () => {
  const plugin = JSON.parse(readFileSync(join(home, '.claude-plugin/plugin.json'), 'utf8')).version
  assert.equal(JSON.parse(readFileSync(join(home, 'package.json'), 'utf8')).version, plugin)
  assert.match(readFileSync(join(home, 'CHANGELOG.md'), 'utf8'), new RegExp(`^## ${plugin.replaceAll('.', '\\.')}$`, 'mu'))
})
