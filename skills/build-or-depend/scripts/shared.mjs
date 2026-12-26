import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** `--name value`, `--flag` and the rest in `_`. An option nobody knows is an error: a typo must not change what is measured. */
export function parseArgs(argv, { flags = [], values = [] }) {
  const out = { _: [] }
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(usage())
    process.exit(0)
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (!arg.startsWith('--')) { out._.push(arg); continue }
    const [name, inline] = arg.slice(2).split(/=(.*)/su)
    if (flags.includes(name)) out[name] = true
    else if (values.includes(name)) {
      const value = inline ?? argv[++index]
      if (value === undefined) fail(`--${name} needs a value`)
      out[name] = value
    } else fail(`unknown option --${name}`, { help: true })
  }
  return out
}

/** How the running tool is used: the comment at the top of its own file. */
function usage() {
  const own = /\/\*([\s\S]*?)\*\//u.exec(readFileSync(process.argv[1], 'utf8'))?.[1] ?? ''
  return own.split('\n').map((line) => line.replace(/^ \* ?/u, '')).join('\n').trim()
}

export function fail(message, { help = false } = {}) {
  console.error(help ? `${message}\n\n${usage()}` : message)
  process.exit(2)
}

/**
 * TypeScript, to read code with: the project's own, wherever its package manager put it, else one installed for the whole
 * machine, else one `npm install --prefix <this skill> typescript@6` put beside these scripts. Null when there is none.
 */
/** `named` are folders given to the tool by name, which may lie in another project than the one it was started from. */
export function findTypeScript(root, named = []) {
  const places = [root, ...named, ...['packages', 'apps', 'tools'].flatMap((dir) => {
    const at = join(root, dir)
    return existsSync(at) ? readdirSync(at).map((name) => join(at, name)) : []
  }), join(dirname(process.execPath), '..', 'lib'), dirname(dirname(fileURLToPath(import.meta.url)))]
  for (const place of places) {
    try {
      const ts = createRequire(join(place, 'package.json'))('typescript')
      if (typeof ts.createSourceFile === 'function') return ts
    } catch { /* not here */ }
  }
  // Shipped with the whole package, where the skill came as part of it.
  try { return createRequire(import.meta.url)('../../../vendor/typescript.cjs') } catch { return null }
}

/** A whole number that is there, or the usual one. */
export function whole(args, name, usual, { least = 1 } = {}) {
  if (args[name] === undefined) return usual
  const value = Number(args[name])
  if (!Number.isInteger(value) || value < least) fail(`--${name} wants a whole number from ${least}, and not "${args[name]}"`)
  return value
}

export function projectTypeScript(root, named = []) {
  const here = dirname(dirname(fileURLToPath(import.meta.url)))
  return findTypeScript(root, named) ?? fail(`This tool reads code with TypeScript, also plain JavaScript, and found none from ${root} (version 7 and later can no longer be used for this).\nPut one beside the tool, which leaves the project alone:\n  npm install --prefix "${here}" --no-save typescript@6`)
}

/** The files a branch changes against `ref`, new ones too: to judge only what it brings. Null when nobody asked. */
export function changedSince(root, ref) {
  if (ref === undefined) return null
  const git = (...words) => { const r = spawnSync('git', ['-C', root, '-c', 'core.quotepath=off', ...words], { encoding: 'utf8', maxBuffer: 1 << 28 }); if (r.status !== 0) fail(`git said: ${(r.stderr || 'no git here').trim()}`); return r.stdout.split('\0').filter(Boolean) }
  const start = git('merge-base', ref, 'HEAD')[0].trim()
  return new Set([...git('diff', '--name-only', '--no-ext-diff', '--relative', '--diff-filter=d', '-z', start, '--'), ...git('ls-files', '--others', '--exclude-standard', '-z')])
}
