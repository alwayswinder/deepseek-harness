/**
 * DSH 快速对话 — host half.
 *
 * The window is a separate PowerShell/WinForms process (`panel/panel.ps1`): the
 * Desktop shell exposes no window control to plugins, and this half runs in the
 * `ELECTRON_RUN_AS_NODE` child process, where Electron APIs are unavailable. The
 * three sides therefore meet on files plus one same-origin route set:
 *
 *   panel.json    Host → panel   the Workspace list, the Workspace in front, and
 *                                the "show" stamp the panel reacts to
 *   command.json  panel → Host   one click: open a new conversation there
 *   commands SSE  Host → page    the page owns `ctx.uiWorkspace`, so it performs
 *                                the navigation the click asked for
 *
 * Nothing here decides what a Workspace is: the page publishes the list it reads
 * from the Workspace Controller, and the page navigates. This half owns the
 * process, the files, and the relay.
 */
import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Same-origin route the page publishes its Workspace list on. */
const SNAPSHOT_PATH = '/api/quick-dialog/snapshot'

/** Same-origin route the page asks the panel to appear on. */
const SHOW_PATH = '/api/quick-dialog/show'

/** Same-origin route carrying the panel's clicks to the page as Server-Sent Events. */
const COMMANDS_PATH = '/api/quick-dialog/commands'

/** Longest snapshot body accepted. A Workspace list of this size is already absurd. */
const SNAPSHOT_MAX_BYTES = 256 * 1024

/** Recent conversations each Workspace carries, and the panel lists under it. */
const RECENT_SESSIONS_PER_WORKSPACE = 3

/**
 * The dot states the panel draws, in the order the sidebar gives them
 * precedence. A value outside this set is a page build that says something the
 * panel cannot draw, and reads as idle.
 */
const DOT_STATES = new Set(['attention', 'running', 'failed', 'unread', 'idle'])

/**
 * Settle one row's dot state.
 * @param value - the state the page published.
 * @returns a drawable state.
 */
function dotState(value) {
  return typeof value === 'string' && DOT_STATES.has(value) ? value : 'idle'
}

/** How often the command file is checked; the panel writes it on every click. */
const COMMAND_POLL_MS = 200

/**
 * Longest a "show" request may wait in the mailbox before it is treated as
 * stale — a request left behind by a Host that was not running still means
 * something to nobody when it is read an hour later.
 */
const SHOW_REQUEST_TTL_MS = 10_000

/**
 * Resolve `$DSH_HOME` exactly as the harness does: blank means unset, a leading
 * `~` expands to the user directory, and the result is absolute.
 * @returns absolute harness user directory.
 */
function resolveDshHome() {
  const raw = process.env.DSH_HOME
  const value = raw === undefined ? '' : raw.trim()
  if (value === '') return join(homedir(), '.dsh')
  if (value === '~') return homedir()
  if (value.startsWith('~/') || value.startsWith('~\\')) return join(homedir(), value.slice(2))
  return resolve(value)
}

/**
 * Windows PowerShell 5.1, which every Windows install carries and which the panel
 * needs for WinForms on an STA thread.
 * @returns the executable to run the panel script with.
 */
function resolvePowershell() {
  const system = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return existsSync(system) ? system : 'powershell.exe'
}

/**
 * The window-owning process, or 0 when this Host runs without a Desktop window.
 * The Electron main process is this process's parent; a tool or test started from
 * the Host carries the same marker, so the executable is checked too.
 * @returns pid of the process owning the DSH window.
 */
function resolveDshPid() {
  const marked = process.env.ELECTRON_RUN_AS_NODE === '1'
    && /^electron(\.exe)?$/iu.test(basename(process.execPath))
  return marked ? process.ppid : 0
}

/**
 * Replace one file in a step readers never observe half-written.
 * @param path - absolute destination.
 * @param text - complete content.
 */
function writeAtomic(path, text) {
  const staged = `${path}.tmp`
  writeFileSync(staged, text, 'utf8')
  renameSync(staged, path)
}

/**
 * Read one JSON file, treating a missing or unreadable document as absent.
 * @param path - absolute file path.
 * @returns the parsed value, or undefined.
 */
function readJsonFile(path) {
  let text
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    // Absent, or being replaced right now: the next tick reads it again.
    return undefined
  }
  // Windows PowerShell's UTF8 writer emits a BOM, and JSON.parse refuses one.
  // A panel build that still writes it must not turn every click into a no-op.
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  try {
    return JSON.parse(text)
  } catch {
    // A document a killed writer left half-written is skipped, not fatal.
    return undefined
  }
}

/**
 * Collect a request body as JSON under a size cap.
 * @param req - incoming request.
 * @param limit - longest accepted body in bytes.
 * @returns the parsed body.
 */
function readJsonBody(req, limit) {
  return new Promise((accept, refuse) => {
    const chunks = []
    let length = 0
    req.on('data', (chunk) => {
      length += chunk.length
      if (length > limit) {
        refuse(new Error(`request body over ${limit} bytes`))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        accept(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (error) {
        refuse(error)
      }
    })
    req.on('error', refuse)
  })
}

/**
 * Answer one request with JSON.
 * @param res - response to write.
 * @param payload - value to serialize.
 */
function sendJson(res, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(200, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

/**
 * Keep the panel's Workspace list in the form the page published: unknown fields
 * dropped, numbers settled, and the list capped so one bad document cannot make
 * the panel unreadable.
 * @param raw - value the page posted.
 * @returns the list to publish, or undefined when the payload is not a list.
 */
function sanitizeSnapshot(raw) {
  if (raw === null || typeof raw !== 'object') return undefined
  const items = raw.items
  if (!Array.isArray(items)) return undefined
  const cleaned = []
  for (const item of items) {
    if (item === null || typeof item !== 'object') continue
    if (typeof item.workspaceId !== 'string' || item.workspaceId === '') continue
    cleaned.push({
      workspaceId: item.workspaceId,
      title: typeof item.title === 'string' ? item.title : '',
      path: typeof item.path === 'string' ? item.path : '',
      sessions: Number.isFinite(item.sessions) ? Math.max(0, Math.trunc(item.sessions)) : 0,
      updatedAt: Number.isFinite(item.updatedAt) ? item.updatedAt : 0,
      state: dotState(item.state),
      recent: sanitizeRecent(item.recent),
    })
  }
  const current = typeof raw.currentWorkspaceId === 'string' ? raw.currentWorkspaceId : null
  const currentSession = typeof raw.currentSessionId === 'string' ? raw.currentSessionId : null
  return { items: cleaned, currentWorkspaceId: current, currentSessionId: currentSession }
}

/**
 * Keep the recent conversations a Workspace row carries, in the order the page
 * published and capped at what the panel lists.
 * @param raw - value the page put on the Workspace row.
 * @returns the rows to publish; an absent or malformed list becomes empty.
 */
function sanitizeRecent(raw) {
  if (!Array.isArray(raw)) return []
  const recent = []
  for (const entry of raw) {
    if (entry === null || typeof entry !== 'object') continue
    if (typeof entry.sessionId !== 'string' || entry.sessionId === '') continue
    recent.push({
      sessionId: entry.sessionId,
      title: typeof entry.title === 'string' ? entry.title : '',
      updatedAt: Number.isFinite(entry.updatedAt) ? entry.updatedAt : 0,
      state: dotState(entry.state),
    })
    if (recent.length === RECENT_SESSIONS_PER_WORKSPACE) break
  }
  return recent
}

/**
 * Start the panel, publish its list, and stop it when the plugin unloads.
 * @param ctx - host context.
 */
export function apply(ctx) {
  const dataDir = join(resolveDshHome(), 'quick-dialog')
  mkdirSync(dataDir, { recursive: true })
  /** Host → panel: list, front Workspace, and the show stamp. */
  const panelFile = join(dataDir, 'panel.json')
  /** Panel → Host: one click. */
  const commandFile = join(dataDir, 'command.json')
  /** Pet → Host: the screen the pet is on, refreshed whenever the pet moves. */
  const petScreenFile = join(dataDir, 'pet.json')
  /** Panel-owned unfolded Workspaces, so a reopened panel comes back the way it was. */
  const windowFile = join(dataDir, 'window.json')
  const logFile = join(dataDir, 'panel.log')
  /** Host-side trail: what the page sent, and what the panel asked for. */
  const hostLogFile = join(dataDir, 'host.log')
  const script = fileURLToPath(new URL('./panel/panel.ps1', import.meta.url))
  const dshPid = resolveDshPid()

  let revision = 0
  let showAt = 0
  let items = []
  let currentWorkspaceId = null
  /** The Session in the main view, so the panel can mark the conversation it shows. */
  let currentSessionId = null
  /** The screen the pet last published, so every show centers the panel on it. */
  let anchor = null
  /** Last time this Host published a state; the panel ends itself when it stops moving. */
  let aliveAt = Date.now()
  /** @type {Set<import('node:http').ServerResponse>} */
  const streams = new Set()
  /** @type {import('node:child_process').ChildProcess | undefined} */
  let panel
  let disposed = false
  let pollTimer

  /**
   * Append one line to the Host trail.
   * @param message - what happened.
   */
  const hostLog = (message) => {
    try {
      appendFileSync(hostLogFile, `${new Date().toISOString()} ${message}\n`, 'utf8')
    } catch {
      // A trail nobody can append to must not take the plugin down.
    }
  }

  /**
   * Read the screen a document names.
   * @param document - the pet's screen file, or a show request.
   * @returns the screen index, or undefined when the document names none.
   */
  const screenOf = (document) => {
    const screen = Number(document.screen)
    if (!Number.isInteger(screen) || screen < 0) return undefined
    return screen
  }

  /** The complete panel state; every write carries all of it. */
  const panelState = () => JSON.stringify({
    revision, showAt, items, currentWorkspaceId, currentSessionId, aliveAt, anchor,
  })

  // A pet that was already running published its screen before the first click,
  // so even the first show lands on it.
  const initialScreen = screenOf(readJsonFile(petScreenFile) ?? {})
  if (initialScreen !== undefined) anchor = { screen: initialScreen }

  writeAtomic(panelFile, panelState())

  /** Publish the panel's current view; a new revision is what wakes it. */
  const publish = () => {
    revision += 1
    aliveAt = Date.now()
    writeAtomic(panelFile, panelState())
  }

  /**
   * Adopt the screen the pet just published, so a show that did not come from
   * the pet menu still opens on the screen the pet is on now.
   * @param screen - the published screen index.
   */
  const notePetScreen = (screen) => {
    if (screen === undefined) return
    if (anchor !== null && anchor.screen === screen) return
    anchor = { screen }
    // Not a revision bump: the list did not move, and the panel reads the anchor
    // again only when it is asked to show.
    aliveAt = Date.now()
    writeAtomic(panelFile, panelState())
    hostLog(`pet screen ${screen}`)
  }

  /** Relay one click to every subscribed page. */
  const broadcast = (payload) => {
    const frame = `data: ${JSON.stringify(payload)}\n\n`
    for (const stream of streams) {
      try {
        stream.write(frame)
      } catch (error) {
        // A page that went away mid-write is dropped below by its own close handler.
        streams.delete(stream)
        ctx.logger.warn('quick-dialog: command relay failed: %s', String(error))
      }
    }
  }

  /** Start the panel process unless one is already running. */
  const ensurePanel = () => {
    if (disposed || (panel !== undefined && panel.exitCode === null)) return
    try {
      panel = spawn(resolvePowershell(), [
        '-NoProfile',
        '-NonInteractive',
        '-STA',
        '-ExecutionPolicy', 'Bypass',
        '-File', script,
        '-DataDir', dataDir,
        '-PanelFile', panelFile,
        '-CommandFile', commandFile,
        '-WindowFile', windowFile,
        '-LogFile', logFile,
        '-DshPid', String(dshPid),
      ], {
        // The panel is a window of its own: no console, no inherited stdio.
        windowsHide: true,
        stdio: 'ignore',
        detached: false,
      })
      const started = panel
      started.on('exit', (code, signal) => {
        if (panel === started) panel = undefined
        if (disposed) return
        // A panel that dies is restarted by the next show, not in a loop now.
        ctx.logger.warn('quick-dialog: panel exited (code %s, signal %s)', String(code), String(signal))
      })
      started.on('error', (error) => {
        if (panel === started) panel = undefined
        if (disposed) return
        ctx.logger.warn('quick-dialog: could not start the panel: %s', String(error))
      })
    } catch (error) {
      ctx.logger.warn('quick-dialog: could not start the panel: %s', String(error))
    }
  }

  /**
   * Ask the panel to come to the front, starting it when it is not running.
   * @param nextAnchor - the pet's screen, when the request came from it.
   */
  const requestShow = (nextAnchor) => {
    if (nextAnchor !== undefined) anchor = nextAnchor
    showAt = Math.max(showAt + 1, Date.now())
    publish()
    ensurePanel()
    hostLog(`show requested (anchor ${anchor === null ? 'none' : `screen ${anchor.screen}`})`)
  }

  // The click channel: the panel cannot reach this process, so it leaves one file
  // behind and the Host turns it into a frame for the page.
  pollTimer = setInterval(() => {
    const published = readJsonFile(petScreenFile)
    if (published !== undefined && published !== null) notePetScreen(screenOf(published))
    const command = readJsonFile(commandFile)
    // A document that parsed to `null` is no command either, and reading a
    // field off it would throw inside this timer.
    if (command === undefined || command === null) return
    try {
      rmSync(commandFile, { force: true })
    } catch (error) {
      ctx.logger.warn('quick-dialog: could not clear the command file: %s', String(error))
    }
    // The pet menu asks for the window through the same mailbox, because the pet
    // process cannot reach this one. A request that waited for a Host that was
    // not running is stale by the time it is read, and must not pop the panel up
    // much later.
    if (command.command === 'show') {
      const at = Number(command.at)
      if (Number.isFinite(at) && Date.now() - at <= SHOW_REQUEST_TTL_MS) {
        // The click names its screen; a request without one keeps the screen the
        // pet last published.
        const screen = screenOf(command)
        requestShow(screen === undefined ? undefined : { screen })
      }
      return
    }
    if (command.command === 'open' && typeof command.workspaceId === 'string') {
      broadcast({ type: 'open-workspace', workspaceId: command.workspaceId, at: Date.now() })
      hostLog(`open requested: workspace ${command.workspaceId}`)
      return
    }
    if (command.command === 'open-session' && typeof command.sessionId === 'string') {
      broadcast({ type: 'open-session', sessionId: command.sessionId, at: Date.now() })
      hostLog(`open requested: session ${command.sessionId}`)
    }
  }, COMMAND_POLL_MS)
  pollTimer.unref?.()

  // A heartbeat without a revision bump: a panel left behind by a killed Host
  // must not keep holding the window (and the mutex) across a restart.
  const heartbeat = setInterval(() => {
    // Nothing is watching when no panel process runs, so an idle Host writes nothing.
    if (panel === undefined) return
    aliveAt = Date.now()
    try {
      writeAtomic(panelFile, panelState())
    } catch (error) {
      ctx.logger.warn('quick-dialog: could not refresh the panel state: %s', String(error))
    }
  }, 4000)
  heartbeat.unref?.()

  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: SNAPSHOT_PATH,
      handler: (req, res) => {
        // GET carries the list in the query; POST is kept for a page that can send
        // a body. Both reach the same handler.
        if (req.method !== 'GET' && req.method !== 'POST') {
          res.writeHead(405)
          res.end()
          return
        }
        /**
         * Store one accepted list and answer the page.
         * @param raw - the body the page published.
         */
        const accept = (raw) => {
          const snapshot = sanitizeSnapshot(raw)
          if (snapshot === undefined) {
            hostLog('snapshot refused: not a list')
            sendJson(res, { ok: false, reason: 'invalid' })
            return
          }
          items = snapshot.items
          currentWorkspaceId = snapshot.currentWorkspaceId
          currentSessionId = snapshot.currentSessionId
          publish()
          hostLog(`snapshot accepted: ${items.length} workspaces, current ${currentSessionId === null ? 'none' : currentSessionId}`)
          sendJson(res, { ok: true, revision })
        }
        // The list arrives in the query because a request body does not survive
        // the Desktop page's `dsh-app://` forwarder; the body path stays for a
        // same-origin page that can send one.
        const inline = new URL(req.url ?? '', 'http://localhost').searchParams.get('data')
        if (inline !== null) {
          try {
            accept(JSON.parse(inline))
          } catch (error) {
            ctx.logger.warn('quick-dialog: snapshot query unreadable: %s', String(error))
            hostLog('snapshot refused: unreadable query')
            sendJson(res, { ok: false, reason: 'invalid' })
          }
          return
        }
        void readJsonBody(req, SNAPSHOT_MAX_BYTES).then((body) => {
          accept(body)
        }, (error) => {
          ctx.logger.warn('quick-dialog: snapshot body refused: %s', String(error))
          hostLog('snapshot refused: body')
          sendJson(res, { ok: false, reason: 'refused' })
        })
      },
    }), `quick-dialog: POST ${SNAPSHOT_PATH}`)

    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: SHOW_PATH,
      handler: (req, res) => {
        if (req.method !== 'GET' && req.method !== 'POST') {
          res.writeHead(405)
          res.end()
          return
        }
        requestShow()
        sendJson(res, { ok: true, items: items.length })
      },
    }), `quick-dialog: POST ${SHOW_PATH}`)

    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: COMMANDS_PATH,
      handler: (req, res) => {
        if (req.method !== 'GET') {
          res.writeHead(405)
          res.end()
          return
        }
        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        })
        // A comment frame opens the stream now, so a page that subscribes sees it
        // live rather than when the first click arrives.
        res.write(': quick-dialog commands\n\n')
        streams.add(res)
        hostLog(`page subscribed (${streams.size} stream(s))`)
        const forget = () => { streams.delete(res) }
        req.on('close', forget)
        res.on('error', forget)
      },
    }), `quick-dialog: GET ${COMMANDS_PATH}`)
  })

  // Starting here rather than on the first request makes the first hotkey press
  // instant; the panel opens hidden and waits for a show stamp.
  ensurePanel()

  ctx.effect(() => () => {
    disposed = true
    if (pollTimer !== undefined) clearInterval(pollTimer)
    clearInterval(heartbeat)
    for (const stream of streams) {
      try {
        stream.end()
      } catch (error) {
        ctx.logger.warn('quick-dialog: closing a command stream failed: %s', String(error))
      }
    }
    streams.clear()
    const running = panel
    panel = undefined
    if (running !== undefined && running.exitCode === null) {
      try {
        running.kill()
      } catch (error) {
        ctx.logger.warn('quick-dialog: stopping the panel failed: %s', String(error))
      }
    }
  }, 'quick-dialog: panel process')
}
