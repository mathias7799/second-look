#!/usr/bin/env node
/* Joins finished branches and tests them together, once, away from your checkout. Finds the one that breaks the rest.
 *   node train.mjs --check "npm test" [--base origin/main] [--setup "npm ci"] [--into train/1] [--root <repo>] [--json] <branch> [<branch>...]
 * What is installed in your checkout is there too, in folders of its own. Give --setup ("pnpm install && pnpm build") when a
 * branch changes what is installed, or when the project needs a build before its tests. The branches are merged in the order given, so put what others build on first. Nothing is pushed, and no branch is
 * changed: the result is a new branch (--into), which you merge the way this repository merges. */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { QUIET, bringInstalled } from './copy.mjs'
import { fail, parseArgs } from './shared.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['json'], values: ['base', 'check', 'setup', 'into', 'root'] })
if (args._.length === 0 || args.check === undefined) fail('give --check and at least one branch', { help: true })
const asked = resolve(args.root ?? '.')
const run = (cwd, ...a) => { const r = spawnSync('git', ['-C', cwd, ...a], { encoding: 'utf8', maxBuffer: 1 << 28 }); return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() } }
const root = run(asked, 'rev-parse', '--show-toplevel').out
if (root === '') fail(`${asked} is not in a git repository`)
const commitOf = (name) => run(root, 'rev-parse', '--verify', '--quiet', `${name}^{commit}`).out
const say = (line) => void (args.json || console.log(line))

const baseName = args.base ?? ['origin/HEAD', 'origin/main', 'origin/master', 'main', 'master'].find((name) => commitOf(name) !== '')
const base = baseName === undefined ? '' : commitOf(baseName)
if (base === '') fail(`no base to start from: ${args.base ?? 'give --base <branch>'}`)
const branches = args._.map((name) => ({ name, commit: commitOf(name) || commitOf(`origin/${name}`) }))
const strange = branches.filter(({ commit }) => commit === '')
if (strange.length > 0) fail(`no such branch: ${strange.map(({ name }) => name).join(', ')}`)
const into = args.into ?? `train/${base.slice(0, 7)}-${branches.length}`
if (commitOf(`refs/heads/${into}`) !== '') fail(`${into} is there already: give another name with --into`)

if (!run(root, 'check-ref-format', '--branch', into).ok) fail(`git does not allow a branch by the name "${into}"`)

const at = mkdtempSync(join(tmpdir(), 'train-'))
let child = null, stopped = false
const tidy = () => { if (existsSync(at)) run(root, 'worktree', 'remove', '--force', at); rmSync(at, { recursive: true, force: true }) }
const halt = () => { try { if (child?.pid) process.kill(-child.pid, 'SIGKILL') } catch { /* gone already */ } }
process.on('exit', () => { halt(); tidy() })
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { stopped = true; console.error('Stopped. Nothing was made, and no branch was judged.'); process.exit(130) })
const added = run(root, 'worktree', 'add', '--detach', at, base)
if (!added.ok) { tidy(); fail(`git could not make a worktree: ${added.err}`) }

// What is installed is not in git, so a new worktree has none of it.
try { bringInstalled(realpathSync(root), realpathSync(at)) } catch (error) { fail(error.message) }
const installs = (commit) => run(root, 'diff', '--name-only', base, commit).out.split('\n').some((file) => /(?:^|\/)(?:package\.json|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|requirements[^/]*\.txt|pyproject\.toml|go\.mod|Cargo\.toml)$/u.test(file))
const wants = args.setup === undefined ? branches.filter(({ commit }) => installs(commit)).map(({ name }) => name) : []
if (wants.length > 0) say(`${wants.join(', ')} may change what is installed. If the check fails for that, give --setup "<install command>".`)

/** The base and these branches on top of it. A branch that does not go on is left off, and says on which files. */
function couple(list) {
  run(at, 'reset', '--hard', base)
  // What the last check left behind must not meet the next mix.
  run(at, 'clean', '-fdxq', '-e', 'node_modules')
  const on = [], off = []
  for (const branch of list) {
    if (run(at, 'merge-base', '--is-ancestor', branch.commit, 'HEAD').ok) { on.push({ ...branch, empty: true }); continue }
    const merged = run(at, '-c', 'user.name=train', '-c', 'user.email=train@localhost', '-c', 'commit.gpgSign=false', '-c', 'core.hooksPath=/dev/null', 'merge', '--no-ff', '--no-edit', '--no-verify', '-m', `Merge ${branch.name}`, branch.commit)
    if (merged.ok) { on.push(branch); continue }
    const files = run(at, 'diff', '--name-only', '--diff-filter=U').out.split('\n').filter(Boolean)
    run(at, 'merge', '--abort')
    if (files.length === 0) { off.push({ name: branch.name, why: `git could not merge it: ${merged.err || merged.out}` }); continue }
    off.push({ name: branch.name, why: 'conflict', files, with: on.filter((other) => files.some((file) => run(at, 'diff', '--quiet', `${run(at, 'merge-base', base, other.commit).out}`, other.commit, '--', file).ok === false)).map(({ name }) => name) })
  }
  return { on, off }
}
let checks = 0
/** Set-up is run again for every new mix: a branch may have changed what is installed. */
async function green() {
  checks += 1
  const started = Date.now(), took = () => Math.round((Date.now() - started) / 1000)
  for (const command of [args.setup, args.check]) {
    if (command === undefined) continue
    let tail = ''
    const code = await new Promise((done) => {
      child = spawn(command, { cwd: join(at, relative(root, realpathSync(asked))), shell: true, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...QUIET } })
      const keep = (chunk) => (tail = (tail + chunk).slice(-20_000))
      child.stdout.on('data', keep)
      child.stderr.on('data', keep)
      child.on('close', (exit) => done(exit))
    })
    child = null
    // Killed from outside is no verdict on anybody's work.
    if ((code === null || [130, 137, 143].includes(code)) && !stopped) { fail(`"${command}" was killed before it was done (out of memory?). No branch was judged.`) }
    if (code !== 0) return { ok: false, seconds: took(), step: command, tail: tail.trimEnd().split('\n').slice(-25).join('\n') }
  }
  return { ok: true, seconds: took() }
}

const left = []
let riding = branches, result = null, broken = null, made = null
try {
  for (;;) {
    const { on, off } = couple(riding)
    left.push(...off)
    riding = on
    say(`Joined ${on.length} of ${branches.length} on ${baseName}${off.length > 0 ? `; left off: ${off.map(({ name, files }) => `${name}${files ? ` (${files.join(', ')})` : ''}`).join('; ')}` : ''}. Checking...`)
    result = await green()
    say(`${result.ok ? 'Green' : 'Red'} in ${result.seconds} s.`)
    if (result.ok) break
    const whole = result
    if (riding.length === 0) { broken = 'base'; break }
    // The shortest train that is red ends with the one at fault. The base itself is asked first: it may be red before anybody boards.
    couple([])
    if (!(result = await green()).ok) { broken = 'base'; break }
    let good = 0, bad = riding.length, red = whole
    while (bad - good > 1) {
      const half = Math.floor((good + bad) / 2)
      couple(riding.slice(0, half))
      const now = await green()
      if (now.ok) good = half
      else (bad = half, red = now)
    }
    const guilty = riding[bad - 1]
    couple([guilty])
    const alone = !(await green()).ok
    say(`${guilty.name} ${alone ? 'is red by itself' : `is green by itself, and red after ${riding.slice(0, bad - 1).map(({ name }) => name).join(', ')}`}. Left off.`)
    left.push({ name: guilty.name, why: alone ? 'red by itself' : 'red together with the ones before it', after: alone ? [] : riding.slice(0, bad - 1).map(({ name }) => name), tail: red.tail })
    riding = riding.filter((branch) => branch !== guilty)
  }
  if (broken === null && riding.some(({ empty }) => empty !== true)) {
    couple(riding)
    const kept = run(root, 'branch', into, run(at, 'rev-parse', 'HEAD').out)
    if (!kept.ok) fail(`green, and git could not make ${into}: ${kept.err}`)
    made = into
  }
} finally { tidy() }

if (args.json) console.log(JSON.stringify({ into: made, base: baseName, on: riding.map(({ name }) => name), left, checks, broken, ...(broken === null ? {} : { tail: result.tail }) }, null, 1))
else if (broken === 'base') console.log(`\nThe check fails on ${baseName} alone, in a fresh worktree. If it passes in your checkout, it needs something git does not hold: a build, an .env, a database. Give that as --setup. Otherwise mend ${baseName} first.\n${result.tail}`)
else {
  console.log(made === null ? `\nNo branch was made: ${riding.length === 0 ? 'none of them could ride' : `${riding.map(({ name }) => name).join(', ')} ${riding.length === 1 ? 'is' : 'are'} in ${baseName} already`}.` : `\n${riding.length} of ${branches.length} are on ${made}, green together (${checks} check${checks === 1 ? '' : 's'}): ${riding.map(({ name }) => name).join(', ') || 'none'}`)
  for (const { name, why, files, tail, after, with: others } of left) console.log(`\n${name}: ${why}${files ? ` in ${files.join(', ')}${others?.length ? `, with ${others.join(', ')}` : ''}` : ''}${after?.length ? ` (${after.join(', ')})` : ''}${tail ? `\n${tail.split('\n').map((line) => `  | ${line}`).join('\n')}` : ''}`)
}
process.exitCode = broken === null && left.length === 0 ? 0 : 1
