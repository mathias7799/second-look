/* A working copy to break and join things in, so that nothing done there reaches the project. Nothing to run here. */
import { constants, copyFileSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'

/** Made again by whoever needs it, or nothing a test reads. */
const LEAVE = new Set(['.git', '.next', '.nuxt', '.turbo', '.cache', '.vite', '.vitest', '.nyc_output', '.pnpm-store', '.venv'])
const LARGE = 3 * 1024 ** 3
/** pnpm installs by itself before it runs a script when the lock file has moved on. In a copy that is never what was asked for. */
export const QUIET = { CI: '1', npm_config_verify_deps_before_run: 'false', pnpm_config_verify_deps_before_run: 'false' }

const workspace = (dir) => {
  if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return true
  try { return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).workspaces !== undefined } catch { return false }
}
/** The repository; without one, the workspace the project is in; without that, the project and nothing beside it. */
function topOf(root) {
  let around = null
  for (let dir = root; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return dir
    if (around === null && workspace(dir)) around = dir
    if (dirname(dir) === dir) return around ?? root
  }
}

/** Copies folders. What is installed becomes folders of its own with the same files linked in (hard links, as pnpm itself makes
 *  them): quick, no room taken, and whatever is added, replaced or deleted there stays there. Only a program that writes into an installed file as it stands
 *  would reach the original, and package managers do not, because they share those files in the same way. */
function carrier(from, at) {
  let bytes = 0
  const inside = (path) => path === from || path.startsWith(from + sep)
  const file = (path, to, installed) => {
    if (installed) try { return linkSync(path, to) } catch { /* another disk: copied then */ }
    bytes += statSync(path).size
    if (bytes > LARGE) throw new Error(`More than 3 GB would have to be copied from ${from}. If that is what is installed, set TMPDIR to a folder on the same disk as the project; otherwise clear built files away`)
    copyFileSync(path, to, constants.COPYFILE_FICLONE)
  }
  const link = (path, to, installed, trail) => {
    const says = readlinkSync(path), leads = resolve(dirname(path), says)
    if (inside(leads)) return symlinkSync(relative(dirname(to), join(at, relative(from, leads))) || '.', to)
    let real
    try { real = realpathSync(path) } catch { return undefined }
    // A store outside the project is only read. Code outside it could be written to through the link, so it is brought in.
    if (installed) return symlinkSync(real, to)
    if (!statSync(real).isDirectory()) return file(real, to, false)
    return trail.includes(real) ? undefined : walk(real, to, false, [...trail, real])
  }
  const walk = (dir, to, installed, trail = []) => {
    mkdirSync(to, { recursive: true })
    const entries = readdirSync(dir, { withFileTypes: true })
    const atRoot = entries.some(({ name }) => name === 'package.json')
    for (const entry of entries) {
      if (LEAVE.has(entry.name) || (atRoot && !installed && entry.name === 'coverage')) continue
      const path = join(dir, entry.name), target = join(to, entry.name)
      if (entry.isSymbolicLink()) link(path, target, installed || entry.name === 'node_modules', trail)
      else if (entry.isDirectory()) walk(path, target, installed || entry.name === 'node_modules', trail)
      // What a package manager notes for itself lies outside the packages, and it writes into those files as they stand.
      else if (entry.isFile()) file(path, target, installed && !/^(?:node_modules|\.pnpm|\.bin|\.store)$/u.test(basename(dir)))
    }
  }
  return walk
}

/** { root, remove }: `root` is where the project's own root is in the copy. */
export function copyOf(root) {
  const from = realpathSync(topOf(root)), at = realpathSync(mkdtempSync(join(tmpdir(), 'prove-tests-')))
  const remove = () => rmSync(at, { recursive: true, force: true, maxRetries: 3 })
  try { carrier(from, at)(from, at, false) } catch (error) { remove(); throw error }
  return { root: join(at, relative(from, realpathSync(root))), remove }
}

/** What is installed in a checkout, for a worktree of it that has none. */
export function bringInstalled(from, at) {
  const carry = carrier(from, at)
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name), to = join(at, relative(from, path))
      if (LEAVE.has(entry.name)) continue
      if (entry.name === 'node_modules') { if (!existsSync(to) && statSync(path, { throwIfNoEntry: false })?.isDirectory()) carry(entry.isSymbolicLink() ? realpathSync(path) : path, to, true) }
      else if (entry.isDirectory() && existsSync(to) && lstatSync(to).isDirectory()) walk(path)
    }
  }
  walk(from)
}
