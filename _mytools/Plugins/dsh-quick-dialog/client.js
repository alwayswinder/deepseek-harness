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
     * Project the Workspace Controller into the flat list the panel renders.
     * Recency comes from the members' `updatedAt`, so a Workspace with no stored
     * timestamp still sorts by what happened in it last. Each row also carries the
     * recently active conversations the panel unfolds under it.
     * @param workspaces - the Workspace list snapshot.
     * @param sessions - the Session list snapshot.
     * @returns the snapshot body the Host publishes to the panel.
     */
    function buildSnapshot(workspaces, sessions) {
      const archived = new Set(workspaces.archivedSessionIds ?? [])
      /**
       * Whether a Workspace has work under way right now.
       * @param workspace - one Workspace view.
       * @returns true when any of its conversations is running.
       */
      const workspaceRunning = (workspace) => workspace.sessionIds
        .some((id) => !archived.has(id) && sessions.byId[id] !== undefined && sessions.byId[id].running === true)
      const items = workspaces.items.map((workspace) => {
        let updatedAt = Date.parse(workspace.updatedAt ?? '')
        if (!Number.isFinite(updatedAt)) updatedAt = 0
        const recent = []
        for (const id of workspace.sessionIds) {
          const row = sessions.byId[id]
          // An archived conversation is not one the panel should offer to open.
          if (row === undefined || archived.has(id)) continue
          const at = row.updatedAt
          if (typeof at === 'number' && at > updatedAt) updatedAt = at
          const title = typeof row.displayTitle === 'string' && row.displayTitle !== ''
            ? row.displayTitle
            : (typeof row.title === 'string' ? row.title : '')
          // Each conversation says whether its agent is working, so the panel can
          // mark every one of them rather than only the one in the main view.
          recent.push({ sessionId: id, title, updatedAt: typeof at === 'number' ? at : 0, running: row.running === true })
        }
        recent.sort((left, right) => right.updatedAt - left.updatedAt)
        return {
          workspaceId: workspace.workspaceId,
          title: typeof workspace.title === 'string' && workspace.title !== ''
            ? workspace.title
            : baseName(workspace.path),
          path: workspace.path,
          sessions: workspace.sessionIds.length,
          updatedAt,
          running: workspaceRunning(workspace),
          recent: recent.slice(0, RECENT_LIMIT),
        }
      })
      const currentSessionId = mainViewSessionId(sessions)
      return {
        items,
        currentWorkspaceId: owningWorkspaceId(workspaces.items, currentSessionId),
        currentSessionId,
      }
    }

    const plugin = {
      name: 'quick-dialog-client',
      inject: ['workspaces', 'sessions', 'shortcuts', 'uiWorkspace'],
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
          const body = buildSnapshot(ctx.workspaces.list.getSnapshot(), ctx.sessions.list.getSnapshot())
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
          return () => {
            stopWorkspaces()
            stopSessions()
            if (publishTimer !== undefined) {
              clearTimeout(publishTimer)
              publishTimer = undefined
            }
          }
        }, 'quick-dialog: workspace and running-state publication')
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
