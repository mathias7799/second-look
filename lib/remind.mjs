/* When an agent is about to stop: what did it leave behind in what it just wrote? Off until settings.json says remindAgent.
 * Says at most three things, only of the kinds that were nearly always right, and never the same thing twice. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { git, home } from './collect.mjs'
import { KINDS } from './kinds.mjs'

const SURE = 0.7, MOST = 3
/** A hook must never be why somebody cannot work: whatever goes wrong here, it says nothing. */
try {
  const input = JSON.parse(readFileSync(0, 'utf8') || '{}'), root = git(input.cwd ?? '.', 'rev-parse', '--show-toplevel')?.trim()
  const settings = root && existsSync(join(root, '.second-look', 'settings.json')) ? JSON.parse(readFileSync(join(root, '.second-look', 'settings.json'), 'utf8')) : {}
  if (settings.remindAgent === true && input.stop_hook_active !== true && /\.(?:[cm]?[jt]sx?|vue|svelte|astro|css|scss)$/mu.test(git(root, 'status', '--porcelain') ?? '')) {
    const { take, place } = await import('./look.mjs'), { version } = JSON.parse(readFileSync(join(home, '.claude-plugin', 'plugin.json'), 'utf8'))
    const store = join(resolve(root, git(root, 'rev-parse', '--git-common-dir').trim()), 'second-look'), file = join(store, 'reminded.json')
    const told = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
    const { open } = await take(root, { base: 'HEAD', tools: ['slop', 'audit', 'twins'], version, quiet: true })
    const list = open.filter((one) => !told.includes(one.id) && (one.odds >= SURE || (one.kind === 'copies-apart' && one.weight >= 2) || one.kind === 'hollow-test' || one.kind === 'copied-whole')).slice(0, MOST)
    if (list.length > 0) {
      mkdirSync(store, { recursive: true })
      writeFileSync(file, JSON.stringify([...told, ...list.map(({ id }) => id)].slice(-500)))
      console.log(JSON.stringify({ decision: 'block', reason: `Second Look read the lines that are not committed yet and would open ${list.length === 1 ? 'this' : 'these'} before you stop:\n${list.map((one) => `- ${place(one)} ${KINDS[one.kind].title}: ${one.what.slice(0, 180)}. ${KINDS[one.kind].ask}`).join('\n')}\nOpen each. Fix it if it is a leftover of what you just did. If it is intentional, or is not yours to change, leave it and say so in one line. This is said once.` }))
    }
  }
} catch { /* nothing */ }
