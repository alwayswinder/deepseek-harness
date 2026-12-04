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
check(
  ['uiWorkspace', 'shortcuts', 'uiSession', 'uiSession.sessionStatus'].every(name => plugin.inject.includes(name)),
  'inject names the services it uses',
)

const registered = []
const disposers = []
const starts = []
const openings = []
const listeners = new Set()
const sessionListeners = new Set()
const statusListeners = new Set()

// The status table is what makes a dot more than "running": a pending request,
// an unread completion, and a failed one all live here.
const statuses = new Map([
  ['s-1', { running: false, pendingInteraction: undefined, completionUnread: true, completionFailed: false }],
  ['s-2', { running: true, pendingInteraction: undefined, completionUnread: false, completionFailed: false }],
  ['s-3', { running: true, pendingInteraction: 'question', completionUnread: false, completionFailed: false }],
  ['s-6', { running: false, pendingInteraction: undefined, completionUnread: true, completionFailed: true }],
])

const workspacesList = {
  getSnapshot: () => ({
    items: [
      {
        workspaceId: 'w-1',
        title: 'DSH',
        path: 'E:\\AI\\DSH',
        sessionIds: ['s-1', 's-2', 's-3', 's-7', 's-4', 's-5'],
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      { workspaceId: 'w-2', title: '', path: 'E:\\Unreal\\CitySample', sessionIds: [], updatedAt: '' },
      { workspaceId: 'w-3', title: 'Failed', path: 'E:\\AI\\Failed', sessionIds: ['s-6'], updatedAt: '' },
      // Only a blank conversation: nothing to count, nothing to unfold.
      { workspaceId: 'w-4', title: 'Scratch', path: 'E:\\AI\\Scratch', sessionIds: ['s-8'], updatedAt: '' },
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
        ids: ['s-1', 's-2', 's-3', 's-5', 's-6', 's-7', 's-8'],
        byId: {
          's-1': {
            id: 's-1',
            title: 'older',
            displayTitle: 'older',
            updatedAt: Date.parse('2026-12-01T00:00:00.000Z'),
            retainedBy: { mainView: 1 },
            running: false,
          },
          's-2': {
            id: 's-2',
            title: 'newest',
            displayTitle: 'newest',
            updatedAt: Date.parse('2026-12-03T00:00:00.000Z'),
            retainedBy: {},
            running: true,
          },
          's-3': {
            id: 's-3',
            displayTitle: 'middle',
            updatedAt: Date.parse('2026-12-02T00:00:00.000Z'),
            retainedBy: {},
            running: true,
          },
          's-4': {
            id: 's-4',
            displayTitle: 'archived',
            updatedAt: Date.parse('2026-12-10T00:00:00.000Z'),
            retainedBy: {},
            running: true,
          },
          's-5': {
            id: 's-5',
            displayTitle: 'read',
            updatedAt: Date.parse('2026-11-01T00:00:00.000Z'),
            retainedBy: {},
            running: false,
          },
          's-6': {
            id: 's-6',
            displayTitle: 'failed',
            updatedAt: Date.parse('2026-12-01T00:00:00.000Z'),
            retainedBy: {},
            running: false,
          },
          // Blank Sessions hold no conversation yet: recent activity, but not a
          // conversation any row may count or list.
          's-7': {
            id: 's-7',
            displayTitle: 'blank',
            updatedAt: Date.parse('2026-12-09T00:00:00.000Z'),
            retainedBy: {},
            running: false,
            blank: true,
          },
          's-8': {
            id: 's-8',
            displayTitle: 'blank',
            updatedAt: Date.parse('2026-12-05T00:00:00.000Z'),
            retainedBy: {},
            running: false,
            blank: true,
          },
        },
      }),
      subscribe: (listener) => {
        sessionListeners.add(listener)
        return () => { sessionListeners.delete(listener) }
      },
    },
  },
  uiSession: {
    sessionStatus: {
      getSnapshot: () => statuses,
      subscribe: (listener) => {
        statusListeners.add(listener)
        return () => { statusListeners.delete(listener) }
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
  // Strict service read, as Cordis exposes it: `uiSession.sessionStatus` is its
  // own service, so the plugin reads it here instead of injecting it.
  get: (name) => name === 'uiSession.sessionStatus' ? ctx.uiSession.sessionStatus : undefined,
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
check(body.items.length === 4, 'every Workspace published')
check(body.items[0].workspaceId === 'w-1', 'Workspace ids carried')
// s-4 is archived and s-1 is the main view's blank: four conversations remain
// of the six members the Workspace stores (s-4 archived, s-7 blank).
check(body.items[0].sessions === 4, 'the count is what the panel would list')
// The newest member is the archived s-4; the newest conversation activity is
// the blank s-7. Recency follows the latter and skips the former.
check(body.items[0].updatedAt === Date.parse('2026-12-09T00:00:00.000Z'), 'recency skips archived members only')
check(body.items[1].title === 'CitySample', 'a nameless Workspace is titled by its directory')
check(body.currentWorkspaceId === 'w-1', 'the Workspace in front is named')
check(body.currentSessionId === 's-1', 'the Session in front is named')
check(body.items[0].recent.length === 3, 'three recent conversations per Workspace')
check(
  JSON.stringify(body.items[0].recent.map(entry => entry.sessionId)) === JSON.stringify(['s-2', 's-3', 's-1']),
  'recent conversations are ordered by activity',
)
check(!body.items[0].recent.some(entry => entry.sessionId === 's-4'), 'archived conversations are left out')
check(!body.items[0].recent.some(entry => entry.sessionId === 's-7'), 'a blank conversation is left out')
check(body.items[0].recent[0].title === 'newest', 'a conversation row carries its title')
// The dots report the sidebar's state, so a running conversation, a pending
// request, and an unread completion stay distinguishable.
check(
  JSON.stringify(body.items[0].recent.map(entry => [entry.sessionId, entry.state]))
    === JSON.stringify([['s-2', 'running'], ['s-3', 'attention'], ['s-1', 'unread']]),
  'each recent conversation carries its dot state',
)
check(body.items[0].state === 'attention', 'a Workspace reports the highest state among its conversations')
check(body.items[1].state === 'idle', 'a Workspace with nothing to report says so')
check(body.items[2].state === 'failed', 'a failed unread completion survives into the Workspace state')
check(body.items[3].sessions === 0, 'a blank conversation is not a conversation')
check(body.items[3].recent.length === 0, 'a blank conversation is not listed')
check(body.items[3].state === 'idle', 'a Workspace holding only a blank has nothing to report')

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

// Reading a conversation clears its reminder without touching either list.
const beforeStatus = fetches.length
for (const listener of statusListeners) listener()
await new Promise(resolve => setTimeout(resolve, 2300))
check(fetches.length > beforeStatus, 'a status change republishes the list')

for (const dispose of disposers) if (typeof dispose === 'function') dispose()

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed`)
  process.exitCode = 1
} else {
  console.log('\nall browser-half checks passed')
}
