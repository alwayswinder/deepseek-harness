/**
 * Browser-half smoke test: runs client.js against a stub module loader, Context,
 * and DOM globals, then checks the two channels and the navigation it performs.
 * No DSH, no browser.
 *
 * Run: node tools/client-smoke.mjs   (from the plugin directory)
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const failures = []
const check = (condition, label) => {
  if (condition) console.log(`ok  ${label}`)
  else { failures.push(label); console.log(`FAIL ${label}`) }
}

const fetches = []
let loadSpec
let eventSource

globalThis.window = {
  __ModuleLoader__: {
    // The real loader registers a factory and calls it with its own `require`;
    // this half needs no module, so the stub hands it an unused one.
    load: (spec) => { loadSpec = spec },
  },
}
globalThis.fetch = async (url, init) => {
  fetches.push({ url, init })
  return { ok: true, json: async () => ({ ok: true }) }
}
globalThis.EventSource = class {
  constructor(url) {
    this.url = url
    this.listeners = []
    eventSource = this
  }
  close() {}
}

await import(pathToFileURL(join(import.meta.dirname, '..', 'client.js')).href)
check(loadSpec !== undefined, 'bundle registered through __ModuleLoader__')
check(loadSpec.id === '@local/dsh-quick-dialog', 'bundle id is the package name')

const plugin = loadSpec.factory(() => { throw new Error('this half requires no platform module') })
check(typeof plugin.apply === 'function', 'factory exports apply')
check(plugin.inject.includes('uiWorkspace') && plugin.inject.includes('shortcuts'), 'inject names the services it uses')

const registered = []
const disposers = []
const starts = []
const openings = []
const listeners = new Set()
const sessionListeners = new Set()

const workspacesList = {
  getSnapshot: () => ({
    items: [
      {
        workspaceId: 'w-1',
        title: 'DSH',
        path: 'E:\\AI\\DSH',
        sessionIds: ['s-1', 's-2', 's-3', 's-4'],
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      { workspaceId: 'w-2', title: '', path: 'E:\\Unreal\\CitySample', sessionIds: [], updatedAt: '' },
    ],
    archivedSessionIds: ['s-4'],
    pinnedSessionIds: [],
  }),
  subscribe: (listener) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  },
}

const ctx = {
  workspaces: { list: workspacesList },
  sessions: {
    list: {
      getSnapshot: () => ({
        ids: ['s-1', 's-2', 's-3'],
        byId: {
          's-1': {
            id: 's-1',
            title: 'older',
            displayTitle: 'older',
            updatedAt: Date.parse('2026-12-02T00:00:00.000Z'),
            retainedBy: { mainView: 1 },
            running: false,
          },
          's-2': {
            id: 's-2',
            title: 'newest',
            displayTitle: 'newest',
            updatedAt: Date.parse('2026-11-01T00:00:00.000Z'),
            retainedBy: {},
            running: true,
          },
          's-3': {
            id: 's-3',
            displayTitle: 'middle',
            updatedAt: Date.parse('2026-11-15T00:00:00.000Z'),
            retainedBy: {},
            running: true,
          },
          's-4': {
            id: 's-4',
            displayTitle: 'archived',
            updatedAt: Date.parse('2026-12-03T00:00:00.000Z'),
            retainedBy: {},
            running: true,
          },
        },
      }),
      subscribe: (listener) => {
        sessionListeners.add(listener)
        return () => { sessionListeners.delete(listener) }
      },
    },
  },
  shortcuts: {
    register: (definition) => {
      registered.push(definition)
      return () => {}
    },
  },
  uiWorkspace: {
    startSession: (workspaceId) => { starts.push(workspaceId) },
    openSession: (sessionId) => { openings.push(sessionId) },
  },
  effect: (fn) => {
    const dispose = fn()
    disposers.push(dispose)
    return () => { dispose?.() }
  },
}

plugin.apply(ctx)
await new Promise(resolve => setTimeout(resolve, 50))

check(registered.length === 1, 'one command registered')
const command = registered[0] ?? {}
check(command.id === 'quick-dialog.open', 'command id')
check(JSON.stringify(command.defaults ?? {}) === '{}', 'no key is claimed: the pet menu is the entry')
check(command.resolve().status === 'handled', 'command resolves to an action')
check(typeof command.label() === 'string' && command.label().length > 0, 'command has a label')

check(eventSource !== undefined && eventSource.url === '/api/quick-dialog/commands', 'command stream subscribed')

const publish = fetches.find(entry => entry.url.startsWith('/api/quick-dialog/snapshot'))
check(publish !== undefined, 'a snapshot is published on load')
// The list travels in the query, because a request body does not survive the
// Desktop page's protocol forwarder.
const inline = publish === undefined ? null : new URL(publish.url, 'http://localhost').searchParams.get('data')
check(inline !== null && inline !== undefined, 'the snapshot travels in the query')
const body = inline === null || inline === undefined ? { items: [] } : JSON.parse(inline)
check(body.items.length === 2, 'every Workspace published')
check(body.items[0].workspaceId === 'w-1', 'Workspace ids carried')
check(body.items[0].sessions === 4, 'member count carried')
check(body.items[0].updatedAt === Date.parse('2026-12-02T00:00:00.000Z'), 'recency comes from the newest member')
check(body.items[1].title === 'CitySample', 'a nameless Workspace is titled by its directory')
check(body.currentWorkspaceId === 'w-1', 'the Workspace in front is named')
check(body.currentSessionId === 's-1', 'the Session in front is named')
check(body.items[0].recent.length === 3, 'three recent conversations per Workspace')
check(
  JSON.stringify(body.items[0].recent.map(entry => entry.sessionId)) === JSON.stringify(['s-1', 's-3', 's-2']),
  'recent conversations are ordered by activity',
)
check(!body.items[0].recent.some(entry => entry.sessionId === 's-4'), 'archived conversations are left out')
check(body.items[0].recent[0].title === 'older', 'a conversation row carries its title')
// The dots report work, so every running conversation is marked, not just the one
// in the main view.
check(
  JSON.stringify(body.items[0].recent.map(entry => [entry.sessionId, entry.running]))
    === JSON.stringify([['s-1', false], ['s-3', true], ['s-2', true]]),
  'each recent conversation carries whether it is running',
)
check(body.items[0].running === true, 'a Workspace with work under way says so')
check(body.items[1].running === false, 'a Workspace with nothing running says so')

// A click in the panel arrives as one frame and becomes one navigation.
eventSource.onmessage?.({ data: JSON.stringify({ type: 'open-workspace', workspaceId: 'w-2' }) })
check(starts.length === 1 && starts[0] === 'w-2', 'the click opens that Workspace')
eventSource.onmessage?.({ data: JSON.stringify({ type: 'open-session', sessionId: 's-3' }) })
check(openings.length === 1 && openings[0] === 's-3', 'the click on a conversation opens that Session')
eventSource.onmessage?.({ data: 'not json' })
eventSource.onmessage?.({ data: JSON.stringify({ type: 'open-workspace', workspaceId: 42 }) })
eventSource.onmessage?.({ data: JSON.stringify({ type: 'open-session', sessionId: 42 }) })
check(starts.length === 1 && openings.length === 1, 'malformed frames are ignored')

// A membership change republishes after the debounce.
const before = fetches.length
for (const listener of listeners) listener()
await new Promise(resolve => setTimeout(resolve, 2300))
check(fetches.length > before, 'a change republishes the list')

// So does a conversation starting or finishing: that is what the dots show.
const beforeSessions = fetches.length
for (const listener of sessionListeners) listener()
await new Promise(resolve => setTimeout(resolve, 2300))
check(fetches.length > beforeSessions, 'a running state change republishes the list')

for (const dispose of disposers) if (typeof dispose === 'function') dispose()

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed`)
  process.exitCode = 1
} else {
  console.log('\nall browser-half checks passed')
}
