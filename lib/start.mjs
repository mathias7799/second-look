/* Sets a project up: a folder the team shares, and only what was asked for beyond that. */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { git, home } from './collect.mjs'
import { bold, dim } from './look.mjs'
import { openMemory } from './memory.mjs'

const RULES = `# What holds here

What a newcomer would take for a mistake and is intentional, and what this product lives by. One line each, with the reason.
Agents read this before they look, and add a line when somebody corrects them.

`
const source = JSON.parse(readFileSync(join(home, '.claude-plugin', 'plugin.json'), 'utf8')).repository, repository = /github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?$/u.exec(source ?? '')?.[1]
const WORKFLOW = `name: Second look
on: pull_request
permissions:
  contents: read
jobs:
  look:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with:
          fetch-depth: 0
${repository ? '' : '      # Put the repository you have Second Look from here.\n'}      - uses: ${repository ?? 'OWNER/second-look'}@v1
`

export default function start({ options, root }) {
  const before = openMemory(root), dir = join(root, '.second-look'), made = []
  mkdirSync(dir, { recursive: true })
  if (!before.shared && existsSync(before.path('decisions.jsonl')) && before.dir !== dir) { renameSync(before.path('decisions.jsonl'), join(dir, 'decisions.jsonl')); made.push(`decisions.jsonl, with the ${before.latest.size} decisions made so far`) }
  const memory = openMemory(root)
  memory.prepare()
  if (!existsSync(memory.path('rules.md'))) { writeFileSync(memory.path('rules.md'), RULES); made.push('rules.md') }
  const settings = existsSync(memory.path('settings.json')) ? JSON.parse(readFileSync(memory.path('settings.json'), 'utf8')) : { remindAgent: false, failOn: [], leaveOut: [] }
  if (options.remind) settings.remindAgent = true
  writeFileSync(memory.path('settings.json'), `${JSON.stringify(settings, null, 2)}\n`)
  made.push(`settings.json${options.remind ? ', with the reminder on' : ''}`)
  console.log(`${bold('Set up in .second-look/')}\n${made.map((one) => `  ${one}`).join('\n')}`)
  if (options.github) {
    const file = join(root, '.github', 'workflows', 'second-look.yml')
    if (existsSync(file)) console.log(`\n.github/workflows/second-look.yml is there already and was left as it is.`)
    else { mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, WORKFLOW); console.log(`\n${bold('.github/workflows/second-look.yml')}\n  Marks the lines of a pull request. It asks for no rights but to read, and stops nothing unless settings.json says so.${repository ? '' : '\n  Put the right repository in place of OWNER first.'}`) }
  }
  console.log(`\nCommit the folder, and everybody's decisions count${git(root, 'rev-parse', 'HEAD') === null ? ' (this is no git repository yet)' : ''}.`)
  if (settings.remindAgent) console.log(dim('  The reminder reaches those who have the plugin. For the whole team: claude plugin install second-look@second-look --scope project'))
  if (!settings.remindAgent) console.log(dim('  second-look start --remind    an agent that is about to stop is shown what it left behind, at most three findings, surest kinds only'))
  if (!options.github) console.log(dim('  second-look start --github    the same look on every pull request'))
}
