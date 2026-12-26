#!/usr/bin/env node
/* A second look at code before other people see it. Reads only, sends nothing, and learns what this project keeps on purpose.
 *
 *   second-look                       the whole project: what to open first
 *   second-look branch [<base>]       only what this branch wrote: before a commit, a pull request, a hand-over
 *   second-look show <id | kind>      one finding with its code, or every finding of a kind
 *   second-look keep <id> "<why>"     this is intentional: do not show it again until the code changes
 *   second-look learned               what this project has taught it, and how to undo that
 *   second-look open <id>             take a decision back
 *   second-look start [--remind] [--github]    set the project up
 *   second-look ci [<base>]           for a pull request: a page, marks on the lines, and a red cross only if you ask for one
 *
 *   [--root <project>] [--all] [--json]
 *
 * Nothing is put into the project before `start`: what you keep until then stays on this machine, inside .git.
 * Nobody has to report what was fixed: a finding that was shown and is gone counts as done. */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { git } from './lib/collect.mjs'

const here = dirname(fileURLToPath(import.meta.url))
export const version = JSON.parse(readFileSync(join(here, '.claude-plugin', 'plugin.json'), 'utf8')).version

const words = [], options = {}
const argv = process.argv.slice(2)
for (let i = 0; i < argv.length; i += 1) {
  if (['--root', '--base'].includes(argv[i])) options[argv[i].slice(2)] = argv[++i]
  else if (['--all', '--json', '--remind', '--github', '--hook'].includes(argv[i])) options[argv[i].slice(2)] = true
  else if (['--help', '-h', 'help'].includes(argv[i])) options.help = true
  else if (argv[i] === '--version') options.version = true
  else if (argv[i].startsWith('--')) stop(`There is no option ${argv[i]}. See: second-look --help`)
  else words.push(argv[i])
}
function stop(message) { console.error(message); process.exit(2) }

if (options.version) { console.log(version); process.exit(0) }
if (options.help) { console.log(/\/\*([\s\S]*?)\*\//u.exec(readFileSync(fileURLToPath(import.meta.url), 'utf8'))[1].split('\n').map((line) => line.replace(/^ \* ?/u, '')).join('\n').trim()); process.exit(0) }

const asked = resolve(options.root ?? '.')
if (!existsSync(asked)) stop(`There is no folder ${asked}`)
// Decisions belong to the repository, wherever in it the command was given.
const root = git(asked, 'rev-parse', '--show-toplevel')?.trim() || asked
const COMMANDS = { look: 'look', branch: 'look', show: 'show', keep: 'decide', open: 'decide', learned: 'learned', start: 'start', ci: 'ci' }
const command = words[0] === undefined ? 'look' : words.shift()
if (COMMANDS[command] === undefined) stop(`"${command}" is none of its commands: ${Object.keys(COMMANDS).join(', ')}. See: second-look --help`)
const { default: act } = await import(`./lib/${COMMANDS[command]}.mjs`)
await act({ command, words, options, root, version })
