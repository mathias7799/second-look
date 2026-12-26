/* What this project has taught the tool, in a folder the team shares through git.
 *
 *   .second-look/decisions.jsonl   one line per decision: kept, done, came back. Only ever added to.
 *   .second-look/rules.md          what holds here, in words. Written by people and agents, read before every look.
 *   .second-look/settings.json     what is switched on.
 *
 * Before `second-look start` there is no such folder, and nothing is put into the project: decisions wait inside .git, where
 * the last look of this machine always lies.
 *
 * Nobody has to report a fix: a finding that was shown and is gone was acted on. One that comes back after that was wrong to take out.
 * Counts per kind, and nothing else, are also kept for the person across projects, so a new project does not start from nothing. */
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { git } from './collect.mjs'
import { KINDS } from './kinds.mjs'

const FOLDER = '.second-look'
/** How many decisions elsewhere, or measured before, weigh as much as those made here. */
const BEFORE = 4
/** A kind, or a kind in one folder, is folded away when it was kept this often and hardly ever acted on. */
const ENOUGH = { kind: 6, folder: 3 }, LOW = 0.2
const SETTINGS = { remindAgent: false, failOn: [], leaveOut: [], acrossProjects: true }

const json = (path, usual) => { try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return usual } }
const ownFile = () => join(process.env.SECOND_LOOK_HOME ?? join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'second-look'), 'learned.json')
export const folderOf = (file) => file.split('/').slice(0, -1).slice(0, 2).join('/') || '.'

export function openMemory(root) {
  const common = git(root, 'rev-parse', '--git-common-dir')?.trim(), shared = existsSync(join(root, FOLDER))
  const dir = shared || common === undefined ? join(root, FOLDER) : join(resolve(root, common), 'second-look'), path = (name) => join(dir, name)
  /** The last look, for this checkout alone. Without git it lies beside the decisions, once there are any. */
  const lastFile = common === undefined ? path('last.json') : join(resolve(root, common), 'second-look', `last-${createHash('sha256').update(root).digest('hex').slice(0, 8)}.json`)
  const decisions = (existsSync(path('decisions.jsonl')) ? readFileSync(path('decisions.jsonl'), 'utf8') : '').split('\n').flatMap((row) => { try { return row.trim() === '' ? [] : [JSON.parse(row)] } catch { return [] } })
  const settings = { ...SETTINGS, ...json(path('settings.json'), {}) }
  const rules = existsSync(path('rules.md')) ? readFileSync(path('rules.md'), 'utf8') : ''
  /** The last word on each finding. */
  const latest = new Map(decisions.map((one) => [one.id, one]))

  const count = (list) => list.reduce((sum, { verdict }) => { if (verdict !== 'open') sum[verdict === 'done' ? 'done' : 'kept'] += 1; return sum }, { done: 0, kept: 0 })
  /** Code that was moved keeps the decision that was made about it. */
  const byCode = new Map([...latest.values()].filter(({ code, verdict }) => code && verdict !== 'open').map((one) => [`${one.kind} ${one.code}`, one]))
  const known = (one) => latest.get(one.id) ?? byCode.get(`${one.kind} ${one.code}`)
  const here = new Map(), folders = new Map()
  for (const one of latest.values()) {
    here.set(one.kind, [...(here.get(one.kind) ?? []), one])
    const key = `${one.kind} ${folderOf(one.file)}`
    folders.set(key, [...(folders.get(key) ?? []), one])
  }
  const elsewhere = settings.acrossProjects ? json(ownFile(), {}) : {}

  /** How likely a finding of this kind is worth acting on, here: what was known before, bent by every decision. */
  const odds = (kind) => {
    const { done, kept } = count(here.get(kind) ?? []), own = elsewhere[kind] ?? { done: 0, kept: 0 }
    const others = { done: Math.max(0, own.done - done), kept: Math.max(0, own.kept - kept) }, many = others.done + others.kept
    const known = KINDS[kind]?.right ?? 0.5, start = many === 0 ? known : (known * BEFORE + others.done) / (BEFORE + many)
    return (start * BEFORE + done) / (BEFORE + done + kept)
  }
  /** Why a finding is folded away, or null. What may be a mistake is never folded: being used to it does not fix it. */
  const folded = ({ kind, file }) => {
    if (KINDS[kind]?.fault) return null
    const place = count(folders.get(`${kind} ${folderOf(file)}`) ?? []), all = count(here.get(kind) ?? [])
    if (all.done + all.kept >= ENOUGH.kind && all.done / (all.done + all.kept) <= LOW) return `kept ${all.kept} of ${all.done + all.kept} here`
    if (place.kept >= ENOUGH.folder && place.done === 0) return `kept ${place.kept} of ${place.kept} in ${folderOf(file)}`
    return null
  }

  const write = (list) => {
    if (list.length === 0) return
    prepare()
    appendFileSync(path('decisions.jsonl'), list.map((one) => `${JSON.stringify(one)}\n`).join(''))
    for (const one of list) latest.set(one.id, one)
    if (!settings.acrossProjects) return
    // Numbers only: no name, no path, no project.
    const own = json(ownFile(), {})
    for (const { kind, verdict } of list) { own[kind] ??= { done: 0, kept: 0 }; if (verdict === 'open') own[kind].kept = Math.max(0, own[kind].kept - 1); else own[kind][verdict === 'done' ? 'done' : 'kept'] += 1 }
    try { mkdirSync(join(ownFile(), '..'), { recursive: true }); writeFileSync(ownFile(), `${JSON.stringify(own, null, 1)}\n`) } catch { /* a machine without a home folder learns per project only */ }
  }
  const prepare = () => {
    mkdirSync(dir, { recursive: true })
    if (dir !== join(root, FOLDER)) return
    if (common === undefined) writeFileSync(path('.gitignore'), 'last.json\n')
    // Two branches that both add a line should both keep it.
    if (!existsSync(path('.gitattributes'))) writeFileSync(path('.gitattributes'), 'decisions.jsonl merge=union\n')
  }
  const entry = (one, verdict, why) => ({ id: one.id, kind: one.kind, file: one.file, what: one.what.slice(0, 160), verdict, ...(why ? { why } : {}), ...(one.code ? { code: one.code } : {}), on: new Date().toISOString().slice(0, 10) })

  return {
    dir, settings, rules, decisions, latest, odds, folded, prepare,
    path,
    here: () => new Map([...here].map(([kind, list]) => [kind, count(list)])),
    folders: () => new Map([...folders].map(([key, list]) => [key, count(list)])),
    shared,
    last: () => json(lastFile, null),
    remember: (state) => { try { if (common !== undefined) mkdirSync(join(lastFile, '..'), { recursive: true }); else if (!shared) return; writeFileSync(lastFile, `${JSON.stringify(state)}\n`) } catch { /* a checkout that cannot be written to is read all the same */ } },
    keep: (one, why) => write([entry(one, 'kept', why)]),
    undo: (one) => write([entry(one, 'open')]),

    /** Holds this look against the last one of the same scope, and draws the lesson. */
    learn(found, { version, scope, ran }) {
      const lessons = { done: [], back: [] }, before = json(lastFile, null)
      const now = new Set(found.flatMap((one) => [one.id, ...(one.code ? [`${one.kind} ${one.code}`] : [])]))
      // Another version may see other things, and a tool that did not run has seen nothing.
      if (before?.version === version && before.scope === scope) for (const one of before.shown) {
        if (now.has(one.id) || now.has(`${one.kind} ${one.code}`) || !ran.includes(one.tool)) continue
        if (latest.get(one.id)?.verdict !== 'done') lessons.done.push(entry(one, 'done'))
      }
      for (const one of found) if (latest.get(one.id)?.verdict === 'done') lessons.back.push(entry(one, 'back'))
      // A mistake that is back is a mistake again, and not a taste.
      write([...lessons.done, ...lessons.back.filter(({ kind }) => !KINDS[kind]?.fault)])
      return lessons
    },
    /** A decision to leave a finding alone, as long as the code is what it was then. */
    kept: (one) => { const was = known(one); return was !== undefined && (was.verdict === 'kept' || was.verdict === 'back') && (was.code === undefined || was.code === one.code) ? was : null },
    changedSince: (one) => { const was = latest.get(one.id); return was?.verdict === 'kept' && was.code !== undefined && was.code !== one.code ? was : null },
  }
}
