#!/usr/bin/env node
/* What leans on what: the parts of a project, the loops between them, and the fewest imports to take out to be rid of each (exact up to 14 parts in a loop, close above that).
 *   node map.mjs [--root <project>] [--by <folders deep>] [--rules layers.json] [--json]
 * layers.json lists the parts from the bottom up, and a part may import only from those before it:
 *   ["@app/types", "@app/core", ["@app/web", "@app/api"]]      (those in one list may not import each other)
 * With --rules the exit code is 1 when one is broken or a part is missing from the list, so it can stand in CI. Imports of types alone are told apart. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { graphOf, lineCount, notRead, partsOf, readCode } from './code.mjs'
import { fail, parseArgs, projectTypeScript } from './shared.mjs'

const args = parseArgs(process.argv.slice(2), { flags: ['json'], values: ['root', 'by', 'rules', 'top'] })
const root = resolve(args.root ?? '.'), top = Number(args.top ?? 10)
const ts = projectTypeScript(root)
const code = readCode(root)
if (code.files.size === 0) fail(`no TypeScript or JavaScript in ${root}`)
const graph = graphOf(ts, code)
const partOf = partsOf(code, args.by === undefined ? undefined : Number(args.by))

/** Everything that can be reached from itself, in groups (Tarjan). */
function loopsIn(nodes, next) {
  const index = new Map(), low = new Map(), stack = [], on = new Set(), out = []
  let count = 0
  for (const start of nodes) {
    if (index.has(start)) continue
    const work = [[start, null]]
    while (work.length > 0) {
      const frame = work.at(-1), node = frame[0]
      if (frame[1] === null) { index.set(node, count); low.set(node, count); count += 1; stack.push(node); on.add(node); frame[1] = [...next(node)] }
      const to = frame[1].pop()
      if (to !== undefined) { if (!index.has(to)) work.push([to, null]); else if (on.has(to)) low.set(node, Math.min(low.get(node), index.get(to))); continue }
      if (low.get(node) === index.get(node)) { const group = []; let one; do { one = stack.pop(); on.delete(one); group.push(one) } while (one !== node); if (group.length > 1) out.push(group) }
      work.pop()
      if (work.length > 0) low.set(work.at(-1)[0], Math.min(low.get(work.at(-1)[0]), low.get(node)))
    }
  }
  return out
}

const parts = new Map(), between = new Map()
for (const [file, text] of code.files) {
  const name = partOf(file), part = parts.get(name) ?? { name, files: 0, lines: 0 }
  part.files += 1; part.lines += lineCount(text); parts.set(name, part)
}
for (const [file, list] of graph) for (const edge of list) {
  const [a, b] = [partOf(file), partOf(edge.to)]
  if (a === b) continue
  const key = `${a}\n${b}`, link = between.get(key) ?? { from: a, to: b, count: 0, types: 0, places: [] }
  link.count += 1; if (edge.types === true) link.types += 1
  link.places.push({ file, line: edge.line, to: edge.to, types: edge.types === true, names: edge.names })
  between.set(key, link)
}
const links = [...between.values()]

/** The fewest imports whose removal opens the loop. */
function cut(group) {
  const inside = links.filter(({ from, to }) => group.includes(from) && group.includes(to)), n = group.length
  const place = new Map(group.map((name, i) => [name, i]))
  if (n <= 14) {
    // Every order from the bottom up is tried, by sets: what a new one is imported by from below has to go.
    const weight = Array.from({ length: n }, () => new Array(n).fill(0))
    for (const { from, to, count } of inside) weight[place.get(from)][place.get(to)] = count
    const best = new Float64Array(1 << n).fill(Infinity), last = new Int8Array(1 << n)
    best[0] = 0
    for (let set = 1; set < 1 << n; set += 1) for (let v = 0; v < n; v += 1) {
      if (!(set & (1 << v))) continue
      const below = set & ~(1 << v)
      let cost = best[below]
      for (let u = 0; u < n; u += 1) if (below & (1 << u)) cost += weight[u][v]
      if (cost < best[set]) (best[set] = cost, last[set] = v)
    }
    const order = []
    for (let set = (1 << n) - 1; set > 0; set &= ~(1 << last[set])) order.unshift(last[set])
    const height = new Map(order.map((v, i) => [group[v], i]))
    return inside.filter(({ from, to }) => height.get(from) < height.get(to))
  }
  const open = (list) => loopsIn(group, (node) => list.filter(({ from }) => from === node).map(({ to }) => to)).length === 0
  let rest = inside
  const out = []
  while (!open(rest)) {
    const still = loopsIn(group, (node) => rest.filter(({ from }) => from === node).map(({ to }) => to)).flat()
    const next = rest.filter(({ from, to }) => still.includes(from) && still.includes(to)).sort((x, y) => x.count - y.count)[0]
    out.push(next); rest = rest.filter((link) => link !== next)
  }
  // Some were taken before they had to be: put back what closes nothing, the heaviest first.
  for (const link of [...out].sort((x, y) => y.count - x.count)) if (open([...rest, link])) (rest.push(link), out.splice(out.indexOf(link), 1))
  return out
}
const loops = loopsIn([...parts.keys()], (node) => links.filter(({ from }) => from === node).map(({ to }) => to)).map((group) => ({ parts: group.sort(), cut: cut(group) }))
/** Types are gone when the code runs, and what is loaded later waits: only the rest can meet a half-loaded file. */
const running = (file) => new Set((graph.get(file) ?? []).filter(({ types }) => types === false).map(({ to }) => to))
const fileLoops = loopsIn([...code.files.keys()], running).map((group) => {
  // One way round, the shortest from any file in it.
  let short = null
  for (const start of group.slice(0, 40)) {
    const from = new Map([[start, null]]), queue = [start]
    while (queue.length > 0) {
      const at = queue.shift()
      if (running(at).has(start) && at !== start) { const way = []; for (let one = at; one !== null; one = from.get(one)) way.unshift(one); if (short === null || way.length < short.length) short = way; break }
      for (const to of running(at)) if (group.includes(to) && !from.has(to)) { from.set(to, at); queue.push(to) }
    }
  }
  return { files: group.length, round: short }
}).sort((a, b) => b.files - a.files)

const usedBy = new Map()
for (const [file, list] of graph) for (const to of new Set(list.map((edge) => edge.to))) usedBy.set(to, (usedBy.get(to) ?? new Set()).add(file))
const hubs = [...usedBy].map(([file, set]) => ({ file, users: set.size, parts: new Set([...set].map(partOf)).size, uses: new Set(graph.get(file).map(({ to }) => to)).size, lines: lineCount(code.files.get(file)) })).sort((a, b) => b.users - a.users)

let broken = [], unlisted = []
if (args.rules !== undefined) {
  let layers
  try { layers = JSON.parse(readFileSync(resolve(root, args.rules), 'utf8')) } catch (error) { fail(`${args.rules} cannot be read: ${error.message}`, { help: true }) }
  if (!Array.isArray(layers)) fail(`${args.rules} must be a list, from the bottom up`, { help: true })
  const level = new Map(layers.flatMap((one, i) => [one].flat().map((name) => [name, i])))
  const strange = [...level.keys()].filter((name) => !parts.has(name))
  if (strange.length > 0) fail(`no such part: ${strange.join(', ')}. The parts are: ${[...parts.keys()].join(', ')}`)
  broken = links.filter(({ from, to }) => level.has(from) && level.has(to) && level.get(from) <= level.get(to))
  unlisted = [...parts.keys()].filter((name) => !level.has(name))
  process.exitCode = broken.length + unlisted.length > 0 ? 1 : 0
}

const list = [...parts.values()].map((part) => ({ ...part, uses: links.filter(({ from }) => from === part.name).length, usedBy: links.filter(({ to }) => to === part.name).length })).sort((a, b) => a.uses - b.uses || b.usedBy - a.usedBy)
if (args.json) console.log(JSON.stringify({ parts: list, links: links.map(({ places, ...rest }) => ({ ...rest, places: places.slice(0, 20) })), loops, fileLoops, hubs: hubs.slice(0, 50), broken, unlisted }, null, 1))
else {
  const place = ({ file, line, to, types }) => `${file}:${line} -> ${to}${types ? ' (types only)' : ''}`
  console.log(`${code.files.size} files in ${parts.size} parts, ${links.length} links between them.${notRead(code)}\n\n## Parts, from the bottom up\n${list.slice(0, 40).map(({ name, files, lines, uses, usedBy: by }) => `- ${name}: ${files} files, ${lines} lines, leans on ${uses}, carries ${by}`).join('\n')}${list.length > 40 ? `\n- and ${list.length - 40} more (--json)` : ''}`)
  if (args.rules !== undefined) console.log(`\n## Against the layers: ${broken.length}${broken.map((link) => `\n- ${link.from} imports ${link.to} ${link.count}x: ${link.places.slice(0, 3).map(place).join('; ')}`).join('')}${unlisted.length > 0 ? `\nIn no layer, so nothing is held against them. Add them to the list: ${unlisted.join(', ')}` : ''}`)
  console.log(`\n## Loops between parts: ${loops.length}`)
  for (const loop of loops) console.log(`- ${loop.parts.join(', ')}\n  opened by taking out ${loop.parts.length > 14 ? 'about ' : ''}${loop.cut.reduce((sum, { count }) => sum + count, 0)} imports:${loop.cut.slice(0, 12).map((link) => `\n  - ${link.from} -> ${link.to}, ${link.count}x${link.types === link.count ? ', types only' : ''}: ${link.places.slice(0, 4).map(place).join('; ')}${link.count > 4 ? '; ...' : ''}`).join('')}${loop.cut.length > 12 ? `\n  - and ${loop.cut.length - 12} more links (--json). A loop this wide is one part under many names: look for the piece they all want and move it down` : ''}`)
  console.log(`\n## Loops between files that matter when the code runs: ${fileLoops.length}${fileLoops.slice(0, top).map(({ files, round }) => `\n- ${files} files; shortest way round: ${[...round, round[0]].join(' -> ')}`).join('')}${fileLoops.length > top ? `\n- and ${fileLoops.length - top} more (--json)` : ''}`)
  console.log(`\n## Most leaned on\nA change here is felt widely, and one that itself leans on much passes everybody's changes on.\n${hubs.slice(0, top).map(({ file, users, parts: far, uses, lines }) => `- ${file}: ${users} files in ${far} part${far === 1 ? '' : 's'}, leans on ${uses}, ${lines} lines`).join('\n')}`)
}
