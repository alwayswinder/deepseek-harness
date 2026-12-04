#!/usr/bin/env node
// Search a DeepSeek Harness plugin-market index (format 1) for bundles matching
// a query, then optionally verify the top hits against the npm registry.
//
// The index carries names, descriptions and versions but no download counts and
// no guarantee of freshness, so --verify is the step that decides whether a hit
// is installable at all. A bundle absent from npm can only be listed here.
//
// Usage:
//   node market-scan.mjs -q "video understand"
//   node market-scan.mjs -q "字幕" -c vision --verify 5
//   node market-scan.mjs --refetch          # force a fresh index download

import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'

const DEFAULT_INDEX = 'https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json'
const CACHE_TTL_MS = 6 * 60 * 60 * 1000

/** Resolve DSH home the way the harness does: env first, then ~/.dsh. */
function dshHome() {
  const raw = (process.env.DSH_HOME ?? '').trim()
  if (raw === '') return join(homedir(), '.dsh')
  if (raw.startsWith('~')) return join(homedir(), raw.slice(1).replace(/^[\\/]+/, ''))
  return raw
}

function parseArgs(argv) {
  const opts = { query: '', category: '', limit: 20, verify: 0, index: DEFAULT_INDEX, refetch: false }
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    const value = () => argv[++i]
    switch (flag) {
      case '-q': case '--query': opts.query = value() ?? ''; break
      case '-c': case '--category': opts.category = value() ?? ''; break
      case '-l': case '--limit': opts.limit = Number(value() ?? 20); break
      case '-v': case '--verify': opts.verify = Number(value() ?? 0); break
      case '-i': case '--index': opts.index = value() ?? DEFAULT_INDEX; break
      case '--refetch': opts.refetch = true; break
      case '-h': case '--help': opts.help = true; break
      default: throw new Error(`unknown flag: ${flag}`)
    }
  }
  return opts
}

/** Load the index from cache when fresh, else download and cache it. */
async function loadIndex(index, refetch) {
  if (!/^https?:/i.test(index)) {
    return { data: JSON.parse(await readFile(index, 'utf8')), cache: index, cached: true }
  }
  const cache = join(dshHome(), 'cache', 'plugin-market', `${createHash('sha1').update(index).digest('hex').slice(0, 12)}.json`)
  if (!refetch) {
    try {
      const age = Date.now() - (await stat(cache)).mtimeMs
      if (age < CACHE_TTL_MS) return { data: JSON.parse(await readFile(cache, 'utf8')), cache, cached: true }
    } catch (error) {
      // No usable cache: a missing or half-written file only means we download below.
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error
    }
  }
  const response = await fetch(index, { signal: AbortSignal.timeout(120_000) })
  if (!response.ok) throw new Error(`${index} responded ${response.status}`)
  const text = await response.text()
  await mkdir(dirname(cache), { recursive: true })
  await writeFile(cache, text, 'utf8')
  return { data: JSON.parse(text), cache, cached: false }
}

/** Join every localized string of a field into one searchable blob. */
function flatten(value) {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(flatten).join(' ')
  if (typeof value === 'object') return Object.values(value).map(flatten).join(' ')
  return String(value)
}

/** Score one entry against the query terms; zero means no match. */
function score(entry, terms) {
  const name = entry.name.toLowerCase()
  const title = flatten(entry.title).toLowerCase()
  const description = flatten(entry.description).toLowerCase()
  const keywords = flatten(entry.metadata?.keywords).toLowerCase()
  const category = (entry.metadata?.category ?? '').toLowerCase()
  let total = 0
  let hits = 0
  for (const term of terms) {
    let termScore = 0
    if (name.includes(term)) termScore += 10
    if (title.includes(term)) termScore += 8
    if (keywords.includes(term)) termScore += 6
    if (description.includes(term)) termScore += 4
    if (category === term) termScore += 12
    if (termScore > 0) { total += termScore; hits++ }
  }
  // Entries matching more distinct terms outrank entries matching one term often.
  return hits === 0 ? 0 : total * hits
}

/** Fetch one npm package's facts; null when the registry has no such package. */
async function verifyNpm(name) {
  const encoded = name.replace('/', '%2F')
  try {
    const meta = await (await fetch(`https://registry.npmjs.org/${encoded}`, { signal: AbortSignal.timeout(20_000) })).json()
    if (meta.error) return { name, missing: true }
    const latest = meta['dist-tags']?.latest
    const version = meta.versions?.[latest] ?? {}
    const downloads = await (await fetch(`https://api.npmjs.org/downloads/point/last-month/${encoded}`, { signal: AbortSignal.timeout(20_000) })).json()
    return {
      name,
      version: latest,
      published: meta.time?.[latest]?.slice(0, 10) ?? '',
      monthly: downloads.downloads ?? 0,
      peers: version.peerDependencies ?? {},
      repo: version.repository?.url ?? '',
    }
  } catch {
    return { name, missing: true }
  }
}

function truncate(text, width) {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length <= width ? flat : `${flat.slice(0, width - 1)}…`
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) {
    console.log('node market-scan.mjs -q <query> [-c category] [-l limit] [-v verifyCount] [--refetch]')
    return
  }
  const { data, cache, cached } = await loadIndex(opts.index, opts.refetch)
  const entries = data.plugins ?? []
  console.log(`index: ${entries.length} bundles (${cached ? 'cached' : 'downloaded'}: ${cache})`)

  const terms = opts.query.toLowerCase().split(/\s+/).filter(Boolean)
  let matches = entries
  if (opts.category !== '') {
    const wanted = opts.category.toLowerCase()
    matches = matches.filter(entry => (entry.metadata?.category ?? '').toLowerCase() === wanted)
  }
  if (terms.length > 0) {
    matches = matches
      .map(entry => ({ entry, points: score(entry, terms) }))
      .filter(hit => hit.points > 0)
      .sort((a, b) => b.points - a.points)
      .map(hit => hit.entry)
  }
  console.log(`matched: ${matches.length}\n`)

  const shown = matches.slice(0, opts.limit)
  for (const entry of shown) {
    const version = entry.versions?.[0]?.version ?? '?'
    const category = entry.metadata?.category ?? '-'
    const when = entry.versions?.[0]?.publishTimestamp
      ? new Date(entry.versions[0].publishTimestamp * 1000).toISOString().slice(0, 10)
      : '?'
    console.log(`${entry.name}  v${version}  [${category}]  ${when}`)
    console.log(`    ${truncate(flatten(entry.description), 150)}`)
    if (entry.repository) console.log(`    ${flatten(entry.repository)}`)
    console.log('')
  }

  if (opts.verify > 0) {
    console.log('--- npm verification ---')
    for (const entry of shown.slice(0, opts.verify)) {
      const facts = await verifyNpm(entry.name)
      if (facts.missing) {
        console.log(`${entry.name}: NOT ON NPM (listed only; cannot install)`)
        continue
      }
      const peers = Object.entries(facts.peers).map(([k, v]) => `${k}@${v}`).join(', ') || 'none'
      console.log(`${entry.name}: v${facts.version}  ${facts.published}  月下载 ${facts.monthly}  peers: ${peers}`)
    }
  }
}

main().catch(error => {
  console.error(`market-scan failed: ${error.message}`)
  process.exitCode = 1
})
