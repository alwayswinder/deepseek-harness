/**
 * Host-half smoke test: boots the plugin against a stub Context, drives the
 * same-origin routes with fake request objects, and checks the three file/stream
 * contracts the panel depends on. No DSH, no browser.
 *
 * Run: node tools/smoke.mjs   (from the plugin directory)
 */
import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const home = mkdtempSync(join(tmpdir(), 'quick-dialog-smoke-'))
process.env.DSH_HOME = home

const { apply } = await import(pathToFileURL(join(import.meta.dirname, '..', 'index.js')).href)

const routes = new Map()
const warnings = []
const streams = []
const webCtx = {
  logger: { warn: (message, ...rest) => { warnings.push(`${message} ${rest.join(' ')}`) } },
  effect: (fn) => { const dispose = fn(); return dispose },
  webServer: {
    register: (route) => {
      routes.set(route.path, route.handler)
      return () => { routes.delete(route.path) }
    },
  },
}
const ctx = {
  logger: { warn: (message, ...rest) => { warnings.push(`${message} ${rest.join(' ')}`) } },
  inject: (names, callback) => { callback(webCtx) },
  effect: (fn) => { const dispose = fn(); return () => { dispose?.() } },
}

function fakeRequest(method, url, body) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.destroy = () => {}
  if (body !== undefined) {
    req.end = () => {}
    queueMicrotask(() => {
      req.emit('data', Buffer.from(JSON.stringify(body)))
      req.emit('end')
    })
  }
  return req
}

function fakeResponse(collect) {
  const res = new EventEmitter()
  res.statusCode = 0
  res.headers = {}
  res.chunks = []
  res.writeHead = (code, headers) => { res.statusCode = code; res.headers = headers ?? {}; return res }
  res.write = (chunk) => { res.chunks.push(String(chunk)); collect?.(res, String(chunk)); return true }
  res.end = (chunk) => { if (chunk !== undefined) res.chunks.push(String(chunk)); yes(res) }
  return res
}

const finished = []
function yes(res) { finished.push(res) }

function call(pathWithQuery, method, body) {
  const path = pathWithQuery.split('?')[0]
  const handler = routes.get(path)
  if (handler === undefined) throw new Error(`no route ${path}`)
  const req = fakeRequest(method, pathWithQuery, body)
  const res = fakeResponse()
  handler(req, res)
  return res
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

apply(ctx)
await wait(400)

const failures = []
const check = (condition, label) => {
  if (condition) console.log(`ok  ${label}`)
  else { failures.push(label); console.log(`FAIL ${label}`) }
}

check(routes.has('/api/quick-dialog/snapshot'), 'snapshot route registered')
check(routes.has('/api/quick-dialog/show'), 'show route registered')
check(routes.has('/api/quick-dialog/commands'), 'commands route registered')

const panelFile = join(home, 'quick-dialog', 'panel.json')
const commandFile = join(home, 'quick-dialog', 'command.json')
check(existsSync(panelFile), 'panel state written on load')

const snapshot = {
  items: [
    {
      workspaceId: 'w-1',
      title: 'DSH',
      path: 'E:\\AI\\DSH',
      sessions: 12,
      updatedAt: Date.now(),
      state: 'running',
      recent: [
        { sessionId: 's-1', title: 'first', updatedAt: 3000, state: 'unread' },
        { sessionId: 's-2', title: 'second', updatedAt: 2500, state: 'failed' },
        { sessionId: 's-3', title: 'third', updatedAt: 2000, state: 'bogus' },
        { sessionId: 's-4', title: 'fourth', updatedAt: 500, state: 'attention' },
        { title: 'no id' },
        'not an object',
      ],
    },
    { workspaceId: 'w-2', title: 'CitySample', path: 'E:\\Unreal\\CitySample', sessions: 3, updatedAt: Date.now() - 60000 },
    { title: 'no id', sessions: 1 },
    'not an object',
  ],
  currentWorkspaceId: 'w-2',
  currentSessionId: 's-2',
}
const posted = call('/api/quick-dialog/snapshot', 'POST', snapshot)
await wait(200)
check(posted.statusCode === 200, 'snapshot accepted')
const state = JSON.parse(readFileSync(panelFile, 'utf8'))
check(state.items.length === 2, 'malformed item dropped')
check(state.items[0].workspaceId === 'w-1', 'items published in posted order')
check(state.currentWorkspaceId === 'w-2', 'current workspace published')
check(state.currentSessionId === 's-2', 'the Session in front is published')
check(state.items[0].recent.length === 3, 'each Workspace carries three recent conversations')
check(state.items[0].recent[0].sessionId === 's-1', 'recent conversations keep the published order')
check(state.items[0].state === 'running', 'a Workspace keeps a drawable dot state')
check(state.items[0].recent[0].state === 'unread', 'an unread completion keeps its state')
check(state.items[0].recent[1].state === 'failed', 'a failed completion keeps its state')
check(state.items[0].recent[2].state === 'idle', 'a state the panel cannot draw reads as idle')
check(state.items[1].recent.length === 0, 'a Workspace without recent conversations carries an empty list')
check(state.items[1].state === 'idle', 'a Workspace that never sent a state reads as idle')

// The Desktop page sends the same list in the query, because a request body does
// not survive its protocol forwarder.
const inline = encodeURIComponent(JSON.stringify({
  items: [{ workspaceId: 'w-9', title: 'Inline', path: 'E:\\Inline', sessions: 1, updatedAt: 5 }],
  currentWorkspaceId: 'w-9',
}))
const inlineResponse = call(`/api/quick-dialog/snapshot?data=${inline}`, 'GET')
await wait(200)
const inlineState = JSON.parse(readFileSync(panelFile, 'utf8'))
check(inlineResponse.statusCode === 200, 'a snapshot in a GET query is accepted')
check(inlineState.items.length === 1 && inlineState.items[0].workspaceId === 'w-9', 'the query form replaces the list')

// A page subscribes to the click channel; a click reaches it as one frame.
const stream = call('/api/quick-dialog/commands', 'GET')
check(stream.statusCode === 200, 'command stream opened')
check(stream.chunks[0].startsWith(': quick-dialog commands'), 'stream opens with a comment frame')

writeFileSync(commandFile, JSON.stringify({ command: 'open', workspaceId: 'w-1', at: Date.now() }))
await wait(600)
const frames = stream.chunks.filter(chunk => chunk.startsWith('data: '))
check(frames.length === 1, 'one click relayed once')
if (frames.length === 1) {
  const payload = JSON.parse(frames[0].slice('data: '.length))
  check(payload.type === 'open-workspace' && payload.workspaceId === 'w-1', 'frame names the Workspace')
}
check(!existsSync(commandFile), 'handled command removed')

// A conversation row asks for the Session instead of a new one. The file is
// written by Windows PowerShell, whose UTF8 writer used to prepend a BOM that
// made JSON.parse refuse the whole click.
writeFileSync(commandFile, `\uFEFF${JSON.stringify({ command: 'open-session', sessionId: 's-2', at: Date.now() })}`)
await wait(600)
const sessionFrames = stream.chunks.filter(chunk => chunk.includes('"open-session"'))
check(sessionFrames.length === 1, 'a click on a conversation is relayed')
if (sessionFrames.length === 1) {
  const payload = JSON.parse(sessionFrames[0].slice('data: '.length))
  check(payload.type === 'open-session' && payload.sessionId === 's-2', 'frame names the Session')
}
check(!existsSync(commandFile), 'a command written with a BOM is read and removed')

// A show request bumps the stamp the panel watches.
const before = JSON.parse(readFileSync(panelFile, 'utf8')).showAt
const shown = call('/api/quick-dialog/show', 'POST')
await wait(150)
const after = JSON.parse(readFileSync(panelFile, 'utf8')).showAt
check(shown.statusCode === 200 && after > before, 'show request reaches the panel')

// The pet menu asks through the same mailbox, with no page involved, and names
// the screen it came from.
writeFileSync(commandFile, JSON.stringify({ command: 'show', at: Date.now(), screen: 1 }))
await wait(600)
const mailboxState = JSON.parse(readFileSync(panelFile, 'utf8'))
const fromMailbox = mailboxState.showAt
check(fromMailbox > after, 'a show request in the mailbox opens the panel')
check(!existsSync(commandFile), 'the mailbox is cleared after a show request')
check(mailboxState.anchor?.screen === 1, 'the pet screen reaches the panel')

// The pet also publishes the screen it is on between clicks, so a show opened
// from a key rather than the menu still lands on that screen.
const petFile = join(home, 'quick-dialog', 'pet.json')
writeFileSync(petFile, JSON.stringify({ screen: 2, at: Date.now() }))
await wait(600)
const publishedState = JSON.parse(readFileSync(panelFile, 'utf8'))
check(publishedState.anchor?.screen === 2, 'the pet screen published between shows is adopted')
check(publishedState.showAt === fromMailbox, 'adopting a screen does not open the panel')

// One that waited for a Host which was not running is stale by the time it lands.
writeFileSync(commandFile, JSON.stringify({ command: 'show', at: Date.now() - 60_000 }))
await wait(600)
check(JSON.parse(readFileSync(panelFile, 'utf8')).showAt === fromMailbox, 'a stale show request is dropped')

// An unreadable body is refused rather than stored.
const refused = call('/api/quick-dialog/snapshot', 'POST', { items: 'nope' })
await wait(150)
check(JSON.parse(refused.chunks.join('')).ok === false, 'invalid snapshot refused')

rmSync(home, { recursive: true, force: true })
if (warnings.length > 0) console.log(`warnings: ${warnings.join(' | ')}`)
if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed`)
  process.exitCode = 1
} else {
  console.log('\nall host-half checks passed')
}
process.exit(process.exitCode ?? 0)
