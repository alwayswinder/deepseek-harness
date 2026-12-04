/**
 * DSH 快速对话 browser half.
 *
 * Hand-built lazy-CJS factory artifact: the module system executes this file,
 * which registers the bundle factory through `window.__ModuleLoader__.load`.
 * The factory requires no platform module at all — this half owns no React
 * surface, only a shortcut command and the two channels the panel needs.
 *
 * What happens where:
 *   - this page holds the only copy of the truth (`ctx.workspaces`), so it
 *     publishes the Workspace list to the Host, which hands it to the panel;
 *   - a click in the panel comes back as a Server-Sent Event, and this page
 *     performs it with `ctx.uiWorkspace.startSession` — navigation stays in the
 *     page that owns the main view.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-quick-dialog',
  factory: () => {
    'use strict'
    var module = { exports: {} }

    /** The Host route this page publishes the Workspace list on. */
    const SNAPSHOT_PATH = '/api/quick-dialog/snapshot'
    /** The Host route that makes the panel appear. */
    const SHOW_PATH = '/api/quick-dialog/show'
    /** The Host route carrying the panel's clicks back to this page. */
    const COMMANDS_PATH = '/api/quick-dialog/commands'
    /** The command identity shown in the keyboard-shortcut reference. */
    const COMMAND_ID = 'quick-dialog.open'
    /** Recent conversations the panel lists under each Workspace. */
    const RECENT_LIMIT = 3
    /**
     * Which state wins when a Workspace aggregates its conversations, matching
     * the sidebar: a pending request outranks live work, which outranks a
     * completion reminder.
     */
    const STATE_RANK = { attention: 4, running: 3, failed: 2, unread: 1, idle: 0 }

    /**
     * Read one conversation's dot state with the sidebar's precedence.
     * @param status - the Session status row, when the status table knows it.
     * @param rowRunning - the list row's running flag, used before a status baseline exists.
     * @returns 'attention', 'running', 'failed', 'unread', or 'idle'.
     */
    function stateOf(status, rowRunning) {
      if (status !== undefined && status.pendingInteraction !== undefined) return 'attention'
      if ((status === undefined ? rowRunning : status.running ?? rowRunning) === true) return 'running'
      if (status !== undefined && status.completionUnread === true) {
        return status.completionFailed === true ? 'failed' : 'unread'
      }
      return 'idle'
    }

    /**
     * Whether this page is showing Chinese, for the one string this half owns.
     * @returns true for a Chinese UI language.
     */
    function prefersChinese() {
      const language = typeof navigator === 'object' && navigator !== null ? navigator.language : ''
      return typeof language === 'string' && language.toLowerCase().startsWith('zh')
    }

    /**
     * The last path element of a Workspace directory, for a Workspace the Host
     * never named. Windows and POSIX separators are both accepted.
     * @param path - absolute directory path.
     * @returns the final segment, or the path itself.
     */
    function baseName(path) {
      if (typeof path !== 'string' || path === '') return ''
      const parts = path.split(/[\\/]/u).filter(part => part !== '')
      return parts.length === 0 ? path : parts[parts.length - 1]
    }

    /**
     * The Session that occupies the main view, or null.
     * @param sessions - the Session list snapshot.
     * @returns the main-view Session id.
     */
    function mainViewSessionId(sessions) {
      for (const id of sessions.ids) {
        const row = sessions.byId[id]
        if (row === undefined || (row.retainedBy === undefined ? 0 : row.retainedBy.mainView) === 0) continue
        return id
      }
      return null
    }

    /**
     * The Workspace that lists one Session, or null.
     * @param items - workspace views from the Workspace Controller.
     * @param sessionId - Session to place.
     * @returns the owning Workspace id.
     */
    function owningWorkspaceId(items, sessionId) {
      if (sessionId === null) return null
      const owner = items.find(item => item.sessionIds.includes(sessionId))
      return owner === undefined ? null : owner.workspaceId
    }

    /**
     * Whether a conversation is one the panel may list and count. A blank
     * Session holds no conversation yet: it is the Workspace's provisional New
     * Session row, and the panel starts one from the Workspace row instead.
     * @param row - the Session list row.
     * @returns true for a conversation the panel shows.
     */
    function listable(row) {
      return row.blank !== true
    }

    /**
     * Project the Workspace Controller into the flat list the panel renders.
     * Recency comes from the members' `updatedAt`, so a Workspace with no stored
     * timestamp still sorts by what happened in it last. Each row also carries the
     * recently active conversations the panel unfolds under it, and its count is
     * the number of conversations it would list, so a blank Session cannot make
     * a Workspace claim conversations it never had.
     * @param workspaces - the Workspace list snapshot.
     * @param sessions - the Session list snapshot.
     * @param statuses - Session UI status by identity, when the status table has a snapshot.
     * @returns the snapshot body the Host publishes to the panel.
     */
    function buildSnapshot(workspaces, sessions, statuses) {
      const archived = new Set(workspaces.archivedSessionIds ?? [])
      const currentSessionId = mainViewSessionId(sessions)
      const items = workspaces.items.map((workspace) => {
        let updatedAt = Date.parse(workspace.updatedAt ?? '')
        if (!Number.isFinite(updatedAt)) updatedAt = 0
        const listed = []
        // Archived members are neither activity nor conversations, as in the
        // sidebar. A blank one is activity even when the panel does not list it:
        // starting a new conversation here just touched this Workspace.
        for (const id of workspace.sessionIds) {
          const row = sessions.byId[id]
          if (row === undefined || archived.has(id)) continue
          const at = row.updatedAt
          if (typeof at === 'number' && at > updatedAt) updatedAt = at
          if (!listable(row)) continue
          listed.push(row)
        }
        const recent = []
        let state = 'idle'
        for (const row of listed) {
          const title = typeof row.displayTitle === 'string' && row.displayTitle !== ''
            ? row.displayTitle
            : (typeof row.title === 'string' ? row.title : '')
          // Each conversation reports the same state the sidebar's dot does, so
          // the panel distinguishes live work, a pending request, and a
          // completion nobody has read yet.
          const rowState = stateOf(statuses?.get(row.id), row.running === true)
          if (STATE_RANK[rowState] > STATE_RANK[state]) state = rowState
          recent.push({
            sessionId: row.id,
            title,
            updatedAt: typeof row.updatedAt === 'number' ? row.updatedAt : 0,
            state: rowState,
          })
        }
        recent.sort((left, right) => right.updatedAt - left.updatedAt)
        return {
          workspaceId: workspace.workspaceId,
          title: typeof workspace.title === 'string' && workspace.title !== ''
            ? workspace.title
            : baseName(workspace.path),
          path: workspace.path,
          sessions: listed.length,
          updatedAt,
          state,
          recent: recent.slice(0, RECENT_LIMIT),
        }
      })
      return {
        items,
        currentWorkspaceId: owningWorkspaceId(workspaces.items, currentSessionId),
        currentSessionId,
      }
    }

    const plugin = {
      name: 'quick-dialog-client',
      inject: ['workspaces', 'sessions', 'shortcuts', 'uiSession', 'uiSession.sessionStatus', 'uiWorkspace'],
      /**
       * Register the command and the two channels.
       * @param ctx - client root context with the injected services.
       */
      apply(ctx) {
        const zh = prefersChinese()
        /**
         * Publish the current Workspace list, so a panel that is already open
         * shows the state this page has now.
         * @returns completion of the Host write.
         */
        const publish = async () => {
          const body = buildSnapshot(
            ctx.workspaces.list.getSnapshot(),
            ctx.sessions.list.getSnapshot(),
            // The status table is its own Cordis service, provided by
            // ui-session-status and injected above: the live work, a pending
            // request, and the unread completion marks all come from here.
            ctx.get('uiSession.sessionStatus')?.getSnapshot(),
          )
          try {
            // The list travels in the query, not a request body: the Desktop page
            // runs on `dsh-app://app/`, and a request body through its protocol
            // forwarder fails before the Host sees it (`net::ERR_UNEXPECTED`).
            await fetch(`${SNAPSHOT_PATH}?data=${encodeURIComponent(JSON.stringify(body))}`)
          } catch (error) {
            // A Host that went away is already reported by the connection; the
            // next press republishes.
            console.warn('quick-dialog: could not publish the Workspace list:', error)
          }
        }
        /**
         * Publish, then ask the Host to bring the panel up.
         * @returns completion of both requests.
         */
        const show = async () => {
          await publish()
          try {
            await fetch(SHOW_PATH)
          } catch (error) {
            console.warn('quick-dialog: could not show the panel:', error)
          }
        }
        // The panel is told what exists before anyone asks for it, so the first
        // press paints a list instead of an empty window. Membership and order
        // move while the page runs; a slow trailing publish keeps the panel close
        // enough without a write per keystroke.
        let publishTimer
        const schedulePublish = () => {
          if (publishTimer !== undefined) return
          publishTimer = setTimeout(() => {
            publishTimer = undefined
            void publish()
          }, 2000)
        }
        /**
         * Open a new conversation in one Workspace, reusing its blank Session.
         * @param workspaceId - the Workspace the click named.
         */
        const openWorkspace = (workspaceId) => {
          try {
            ctx.uiWorkspace.startSession(workspaceId)
          } catch (error) {
            console.warn('quick-dialog: could not start a Session:', error)
          }
          // The click changes what is in front and how recently each Workspace
          // moved, so the next open shows the new order.
          void publish()
          schedulePublish()
        }
        /**
         * Bring an existing conversation to the main view.
         * @param sessionId - the Session the click named.
         */
        const openSession = (sessionId) => {
          try {
            ctx.uiWorkspace.openSession(sessionId)
          } catch (error) {
            console.warn('quick-dialog: could not open a Session:', error)
          }
          void publish()
          schedulePublish()
        }

        ctx.effect(() => {
          const definition = {
            id: COMMAND_ID,
            label: () => (zh ? '快速对话（工作区）' : 'Quick dialog (workspaces)'),
            aliases: ['quick dialog', 'workspace palette', '快速对话', '工作区面板'],
            // The pet menu is the entry: no key is claimed, so nothing fires by
            // accident. The command still exists for anyone who wants to bind one
            // in Settings.
            defaults: {},
            regions: ['page', 'editable'],
            modals: [],
            resolve: () => ({ status: 'handled', run: () => { void show() } }),
          }
          try {
            return ctx.shortcuts.register(definition)
          } catch (error) {
            // A catalog that refuses the command entirely must not take the
            // command channel down with it.
            console.warn('quick-dialog: the command could not be registered:', error)
            return () => {}
          }
        }, 'quick-dialog: open command')

        ctx.effect(() => {
          const stopWorkspaces = ctx.workspaces.list.subscribe(schedulePublish)
          // A conversation starting or finishing is what the panel's dots report,
          // so the Session list is a source of change too.
          const stopSessions = ctx.sessions.list.subscribe(schedulePublish)
          // Reading a conversation clears its reminder without touching either
          // list, so the status table drives that repaint as well.
          const stopStatus = ctx.get('uiSession.sessionStatus')?.subscribe(schedulePublish) ?? (() => {})
          return () => {
            stopWorkspaces()
            stopSessions()
            stopStatus()
            if (publishTimer !== undefined) {
              clearTimeout(publishTimer)
              publishTimer = undefined
            }
          }
        }, 'quick-dialog: workspace and status publication')
        void publish()

        ctx.effect(() => {
          const source = new EventSource(COMMANDS_PATH)
          source.onmessage = (event) => {
            let payload
            try {
              payload = JSON.parse(event.data)
            } catch (error) {
              console.warn('quick-dialog: ignored a malformed command:', error)
              return
            }
            if (payload !== null && typeof payload === 'object'
              && payload.type === 'open-workspace' && typeof payload.workspaceId === 'string') {
              openWorkspace(payload.workspaceId)
            } else if (payload !== null && typeof payload === 'object'
              && payload.type === 'open-session' && typeof payload.sessionId === 'string') {
              openSession(payload.sessionId)
            }
          }
          return () => { source.close() }
        }, 'quick-dialog: command channel')
      },
    }

    module.exports = plugin
    return module.exports
  },
})
