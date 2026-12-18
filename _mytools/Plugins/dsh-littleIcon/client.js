/**
 * DSH Little Icon — browser half.
 *
 * Renders the pet's settings on the bundle's own page in the Plugins list
 * (`plugins.bundle.config`, keyed by the package name), so size and
 * translucency sit one click from the plugin list instead of behind the row's
 * own page. The Host owns every value and this half only renders controls and
 * writes through the settings form, so a change reaches the pet without
 * restarting anything: the Host republishes the state file and the pet applies
 * it within a second.
 *
 * It also carries the two directions that have nothing to do with settings. The
 * page reports its own input, so the pet can tell "nobody is there" from "no task
 * is running". And it performs the pet's menu commands: the pet window belongs to
 * another process, so a choice made there reaches the page through the Host: "chat"
 * opens where Chat's own "Open chat links in" preference points — DSH's Browser
 * tab, or the system browser — "git" opens this plugin's own Git page beside the
 * conversation, and "favorites" opens the site library.
 *
 * The Git page is a tab type this plugin registers itself: the right Sidebar's
 * registry is the extension point for exactly that, so the page needs neither the
 * product's Browser tab nor any other shipped viewer. It draws what the Host's
 * Git route answers for the Session's working directory. Listings and details
 * are reads; the remote status check refreshes one tracking ref, Pull moves the
 * local branch, and Discard — which the changes column's Select button turns on,
 * acts on the rows picked there, and asks once more before it does — restores
 * those changes to what `HEAD` holds.
 */

window.__ModuleLoader__.load({
  id: '@local/dsh-little-icon',
  factory: (require) => {
    'use strict'
    const module = { exports: {} }
    const React = require('react')
    const { createSnapshotStore } = require('@deepseek-ai/dsh-client-store')
    const h = React.createElement

    /** Settings namespace; the Host row id. */
    const NS = 'little-icon'

    /** The bundle whose page carries this configuration. */
    const PACKAGE_NAME = '@local/dsh-little-icon'

    /** The Host route that records "the person is still doing something". */
    const ACTIVITY_PATH = '/api/little-icon/activity'

    /** The Host route the pet's menu commands arrive on, as Server-Sent Events. */
    const COMMANDS_PATH = '/api/little-icon/commands'

    /** The Host route that asks the pet to show its own menu at the pointer. */
    const MENU_PATH = '/api/little-icon/menu'

    /** The DeepSeek chat site the pet's "chat" entry opens inside DSH. */
    const CHAT_URL = 'https://chat.deepseek.com'

    /** The right-Sidebar page type that shows an HTTP(S) site inside DSH. */
    const BROWSER_TAB = 'browser'

    /** The row whose "Open chat links in" preference decides where a site opens. */
    const CHAT_NS = 'ui-chat'

    /** The destination that preference takes while nobody has chosen one. */
    const DEFAULT_LINK_OPENING = 'sidebar'

    /** The right-Sidebar page type the pet's "git" entry opens. */
    const GIT_KIND = 'little-icon-git'

    /**
     * That type's implementation identity: the key its definition registers
     * under, and the key its body registers under in `sidebar.right.pane.tab`.
     */
    const GIT_TYPE_ID = '@local/dsh-little-icon/git'

    /** The Host route the Git page reads the Session's repository from. */
    const GIT_PATH = '/api/little-icon/git'

    /** The Host route it reads one changed file's diff from, on a double-click. */
    const GIT_DIFF_PATH = '/api/little-icon/git/diff'

    /** The Host route it reads one commit's changed files from, the same way. */
    const GIT_COMMIT_PATH = '/api/little-icon/git/commit'

    /** The Host route it reads later pages of the history column from, under the same filter. */
    const GIT_COMMITS_PATH = '/api/little-icon/git/commits'

    /** The Host route that refreshes and compares the configured upstream. */
    const GIT_REMOTE_PATH = '/api/little-icon/git/remote'

    /** The Host route that fast-forwards the current branch from its upstream. */
    const GIT_PULL_PATH = '/api/little-icon/git/pull'

    /**
     * The right-Sidebar page type the pet's "favorites" entry opens. The library is
     * edited here rather than in a Browser tab: a guest there cannot request this
     * Host at all (the Desktop cancels every request to the application's own
     * origin), while a page of this plugin's own is same-origin and keeps the
     * connection its fetch needs.
     */
    const FAVORITES_KIND = 'little-icon-favorites'

    /** That page type's implementation identity, in the two stages the registry defines. */
    const FAVORITES_TYPE_ID = '@local/dsh-little-icon/favorites'

    /** Groups that lead the site list whatever order the library holds them in. */
    const LEADING_FAVORITE_GROUPS = ['常用']

    /** The Host route the panel reads the library from. */
    const FAVORITES_DATA_PATH = '/api/little-icon/favorites/data'

    /** The Host route a save is posted to: the whole list, plus the revision it came from. */
    const FAVORITES_SAVE_PATH = '/api/little-icon/favorites/save'

    /**
     * The Host route that restores the changes a selection names. The selection
     * travels in the request body: it is a list, and a path may hold any
     * punctuation, so neither a query parameter nor a joined one would do.
     */
    const GIT_DISCARD_PATH = '/api/little-icon/git/discard'

    /**
     * The Host routes behind the music section of this card. The page cannot list a
     * folder, cannot reach Bilibili, and cannot play a file while the DSH window is
     * hidden — the pet does that — so everything here reads what this machine has and
     * asks the Host for the work.
     */
    const MUSIC_PATH = '/api/little-icon/music'
    const MUSIC_SYNC_PATH = '/api/little-icon/music/sync'
    const MUSIC_DOWNLOAD_PATH = '/api/little-icon/music/download'
    /** POST `?url=`: every link one pasted link stands for, without downloading any. */
    const MUSIC_EXPAND_PATH = '/api/little-icon/music/expand'
    /** POST `?count=`: a set this half just added, so the pet can say how many. */
    const MUSIC_ADDED_PATH = '/api/little-icon/music/added'
    const MUSIC_REMOVE_PATH = '/api/little-icon/music/remove'
    const MUSIC_COMMAND_PATH = '/api/little-icon/music/command'
    /** POST `?volume=`, `?playlist=`, `?shuffle=`, or a step-aside choice: this machine's own. */
    const MUSIC_PREFERENCES_PATH = '/api/little-icon/music/preferences'

    /**
     * The two routes the listening mode needs and nothing else does: the picture
     * this machine's desktop shows, and a stream of the pet's own playback level.
     * Both are Host routes because the page has neither a filesystem nor a way to
     * read audio from another process.
     */
    const WALLPAPER_PATH = '/api/little-icon/wallpaper'
    const LEVEL_PATH = '/api/little-icon/level'

    /**
     * How often the card re-reads the library while it is on screen: a download's
     * progress and the pet's playback live on the Host, so the card follows them
     * rather than being told. The request is a local one and the page is not busy.
     */
    const MUSIC_POLL_MS = 4_000

    /** Volume a machine that has not chosen one plays at; mirrors the Host default. */
    const MUSIC_VOLUME_DEFAULT = 70

    /** Seconds of silence before the pet resumes; the Host's default for a fresh machine. */
    const MUSIC_DUCK_HOLD_DEFAULT = 3

    /** Where a fade leaves the volume; the Host's default for a fresh machine. */
    const MUSIC_DUCK_LEVEL_DEFAULT = 20

    /**
     * The links one pasted link stands for, asked of the Host so that the parsing and
     * the video's own facts stay on the half that talks to Bilibili. A bare video link
     * covers its whole set — every part of a multi-part video, or the episodes of the
     * collection it belongs to — while a link that names a part stays that part.
     * Nothing is downloaded here: a set of a hundred songs is added long before it is
     * fetched.
     * @param request - fetches one Host path and answers its JSON.
     * @param raw - the link as pasted.
     * @returns `{ ok: true, title, links, fresh, total, known }`, or the Host's failure.
     */
    const expandMusicLink = async (request, raw) => {
      const text = String(raw ?? '').trim()
      if (text === '') return { ok: false, reason: 'empty' }
      try {
        return await request(`${MUSIC_EXPAND_PATH}?url=${encodeURIComponent(text)}`)
      } catch (error) {
        console.warn('little-icon: the Host could not expand the link', error)
        return { ok: false, reason: 'network' }
      }
    }

    /**
     * What the Git page's button says into the conversation; the button itself
     * keeps the short `gitCommitAndPush` label. The message is a real user turn,
     * admitted exactly as the composer admits one, so the agent reads it as an
     * instruction and commits and pushes with its own tools.
     */
    const COMMIT_AND_PUSH_PROMPT = '审查本地改动，没有问题就提交并推送吧'

    /** At most one activity ping per window; the Host only needs coarse recency. */
    const ACTIVITY_PING_MS = 15_000

    /** Input that counts as using DSH, so the pet never sleeps while you work. */
    const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'wheel', 'keydown']

    /** Mirrors the Host schema defaults so a control never renders blank. */
    const DEFAULTS = {
      enabled: true,
      size: 160,
      translucent: true,
      idleOpacity: 0.45,
      topmost: true,
      clickAction: 'toggle',
      frameMs: 600,
      pollMs: 800,
      happyMs: 3000,
      boredEverySeconds: 60,
      boredMs: 5000,
      sleepAfterSeconds: 600,
      sleepWhenHiddenSeconds: 20,
      autoHide: true,
      autoHideSeconds: 0,
      alertNotice: true,
      pageMenu: true,
      shotDir: '',
      videoClipDir: 'D:/AI/AI-Anim/Video',
      recordDir: 'D:/AI/Tmp/record',
      musicLinks: [],
      musicDir: '',
    }

    /** Slider bounds, matching the Host schema. */
    const SIZE = { min: 96, max: 320, step: 8 }
    const OPACITY = { min: 0.15, max: 1, step: 0.05 }
    const FRAME_MS = { min: 120, max: 2000, step: 20 }
    const POLL_MS = { min: 200, max: 5000, step: 100 }
    const HOLD_MS = { min: 0, max: 15000, step: 500 }
    const BORED_EVERY_SECONDS = { min: 5, max: 600, step: 5 }
    const BORED_MS = { min: 500, max: 20000, step: 500 }
    const SLEEP_SECONDS = { min: 30, max: 86400, step: 30 }
    const HIDDEN_SECONDS = { min: 2, max: 600, step: 2 }
    const AUTO_HIDE_SECONDS = { min: 0, max: 600, step: 5 }
    const MUSIC_VOLUME = { min: 0, max: 100, step: 1 }
    /** The bounds of the duck hold, which is seconds. */
    const MUSIC_DUCK_HOLD = { min: 0, max: 60, step: 1 }
    /** The bounds of where a fade leaves the volume, which is a percent. */
    const MUSIC_DUCK_LEVEL = { min: 0, max: 100, step: 1 }

    /** How long a slider drag settles before its writes are merged into one. */
    const WRITE_DELAY_MS = 250

    const zh = {
      title: '桌宠',
      summary: '桌面上的像素桌宠：大小与虚化都能在这里调。',
      enable: '启用桌宠',
      enableHint: '关闭会立刻结束桌宠进程，再打开会重新拉起。',
      size: '大小',
      sizeHint: '桌宠窗口边长；鼠标移上去时会完全显示。',
      translucent: '闲置时虚化',
      translucentHint: '鼠标不在桌宠上时半透明，移上去变清晰。',
      opacity: '虚化程度',
      opacityHint: '越小越透明。',
      topmost: '始终置顶',
      topmostHint: '让桌宠浮在其他窗口之上。',
      click: '点击桌宠',
      clickToggle: '收起 / 恢复 DSH',
      clickMinimize: '只最小化 DSH',
      clickNone: '不动作',
      clickHint: '单击（没有拖动的那一次按下）执行的动作。',
      autoHide: '切到别的应用就收起 DSH',
      autoHideHint: 'DSH 还在屏幕上、但前面是别的应用时把它收起来；DSH 自己在最前面时永不自动收起。0 秒就是一切到后台立刻收。',
      autoHideSeconds: '到后台多久才收起',
      alertNotice: '等你回答时提醒',
      alertNoticeHint: '有任务等你回答时，桌宠上方会弹出提示并响一声。',
      pageMenu: '页面空白处右键弹菜单',
      pageMenuHint: '在 DSH 界面的空白处右键，弹出桌宠的右键菜单；输入框、选中的文字和 DSH 自己的右键菜单不受影响。',
      pace: '表情节奏',
      paceHint: '每帧停留的毫秒数。',
      advanced: '更多',
      happyMs: '「开心」保持',
      happyHint: '一轮活干完后开心多久，然后回到待机。',
      boredEvery: '无聊间隔',
      boredHint: '闲着的时候每隔这么久插一次「无聊」（跟鼠标无关，只看有没有任务在跑）。',
      boredMs: '「无聊」时长',
      sleepAfter: '无操作多久「打盹」',
      sleepHint: 'DSH 显示着的时候：鼠标、键盘、拖动桌宠都算操作；一有操作就醒过来回到待机。',
      hiddenSleep: '收起 DSH 后多久「打盹」',
      hiddenSleepHint: '收起后只有拖动桌宠算操作；重新显示 DSH、或点一下桌宠也立刻醒来。',
      pollMs: '状态采样间隔',
      pollMsHint: '宿主读取 agent 状态的间隔；改大更省，改小更跟手。',
      shotDir: '截图存放位置',
      shotDirHint: '右键菜单「截图」存下的 PNG 放在这个文件夹里；留空就放在 DSH 自己的 little-icon/shots 下。',
      shotDirPlaceholder: '留空 = 默认位置',
      shotDirBrowse: '浏览…',
      videoClipDir: '视频截取目录',
      videoClipDirHint: '右键菜单「特殊功能 → 视频截取」下载的片段放在这个文件夹里；那个窗口也记得自己上次用的目录，这里留空就继续用它记住的那个。',
      videoClipDirPlaceholder: '例：D:\\AI\\AI-Anim\\Video',
      recordDir: '录屏存放位置',
      recordDirHint: '右键菜单「特殊功能 → 屏幕录制」存下的 MP4 放在这个文件夹里；留空就放在 DSH 自己的 little-icon/recordings 下。',
      recordDirPlaceholder: '例：D:\\AI\\Tmp\\record',
      music: '听歌',
      musicHint: '右键桌宠菜单的「听歌」用它：播放、暂停、换歌都在桌宠进程里，DSH 收起来也照样放。这里只保存 B站链接；音频文件下载到下面的目录，不放进仓库。换目录后已经下好的文件不会跟着搬，去新目录要重新补全。',
      musicDir: '音乐目录',
      musicDirHint: '音频文件的存放位置；留空就是 DSH 自己的 little-icon/music。指到仓库里的目录会被忽略、改用默认目录——那些文件会被一起提交。',
      musicDirPlaceholder: '留空 = DSH 自己的 little-icon/music',
      musicVolume: '音量',
      musicVolumeHint: '桌宠播放的音量；只存在这台机器上，不写进设置文件，也不跟别的机器同步。',
      groupPet: '桌宠',
      groupMusic: '听歌',
      groupLook: '外观',
      groupBehavior: '行为',
      groupShot: '截图与视频',
      musicPlaylist: '歌单',
      musicPlaylistHint: '桌宠播放哪个歌单；一条链接就是一个歌单，「全部」按库里所有歌的顺序放。只在这台机器上生效，不跟别的机器同步。',
      musicPlaylistAll: '全部（{count} 个歌单）',
      musicPlaylistAllValue: '全部',
      musicPlaylistOption: '{title}（{count} 首）',
      musicShuffle: '随机播放',
      musicShuffleHint: '勾选后换歌在选中的歌单里随机挑一首，不按顺序。只在这台机器上生效，不跟别的机器同步。',
      musicDuck: '别人放音视频时先让开',
      musicDuckHint: '桌宠自己看 Windows 的音频会话：默认出声设备上有别的应用在放（约一秒以上）就先让开，等它安静了再回来。你手动暂停的不算，不会被自动恢复。',
      musicDuckMode: '让开的方式',
      musicDuckModeHint: '淡出：音量在一秒里滑下去、再滑回来，音乐一直不停；暂停：直接停在原地，回来时从原位置继续。',
      musicDuckFade: '淡出（压低音量）',
      musicDuckPause: '暂停播放',
      musicDuckLevel: '淡出到',
      musicDuckLevelHint: '淡出后保留的音量（相对上面那个音量）。设成 0 就是滑到听不见，但仍然在播放，回来时不用重新定位。',
      musicDuckHold: '安静多久再回来',
      musicDuckHoldHint: '别的应用安静这么久之后桌宠才接着放。调太小，两段视频之间的空隙也会来回切。',
      musicAddPlaceholder: '粘贴 B站链接（BV号 / av号 / b23.tv 短链都行）',
      musicAdd: '添加',
      musicAdding: '正在解析并下载，请稍候…',
      musicAdded: '已添加：{title}',
      musicSetAdded: '已加入 {count} 首；点上面的「补全缺失」开始下载',
      musicSetCount: '{count} 首 · 已下载 {ready} 首',
      musicSetOpen: '展开',
      musicSetClose: '收起',
      musicSetRemove: '删除整组',
      musicSetRemoveFiles: '删除整组（{count} 个文件）',
      musicSetRemovePartial: '有 {count} 个文件没能删除（可能正在播放）。',
      musicAlready: '这条链接已经在列表里了。',
      musicList: '歌曲列表',
      musicListEmpty: '还没有链接。粘贴一条 B站视频地址，它会下载成人声/伴奏完整的音频文件。',
      musicMissing: '未下载',
      musicReady: '已下载',
      musicDownloading: '下载中',
      musicFailed: '下载失败',
      musicRemove: '删除',
      musicRemoveHint: '同时删掉这台机器上已下载的文件',
      musicSync: '补全缺失（{count} 首）',
      musicSyncing: '正在下载：{done}/{total}',
      musicSyncNone: '没有缺失的歌曲',
      musicSyncRunning: '已经在补全了，等它下完再试。',
      musicNotPlaying: '桌宠没有在播放',
      musicPlaying: '正在播放：{title}',
      musicPaused: '已暂停：{title}',
      musicDucked: '别的应用在播放，先暂停：{title}',
      musicDuckedFade: '别的应用在播放，已压低音量：{title}',
      musicPlay: '播放',
      musicPause: '暂停',
      musicNext: '下一首',
      musicPrev: '上一首',
      musicCount: '共 {count} 首可用',
      musicExtras: '下面这些文件在这台机器上，但没有对应的链接——多半是链接删掉后文件留下了。',
      musicExtrasRemove: '删除文件',
      musicWarnInsideCheckout: '这个目录在仓库里，下载的音频会被提交进版本库；这一项被忽略，改用了默认目录。',
      musicWarnUnwritable: '这个目录建不出来或不能写，下载会失败；换一个能写的目录。',
      musicReasonEmpty: '链接是空的。',
      musicReasonUnrecognized: '认不出这条链接，只支持 B站视频的 BV/av 号或 b23.tv 短链。',
      musicReasonVideo: '取不到视频信息（{message}）。',
      musicReasonAudio: '取不到音频流（{message}）。',
      musicReasonNoAudio: '这个视频没有音频流，换一个。',
      musicReasonNetwork: '网络请求失败：{message}',
      musicReasonWrite: '音频写不进音乐目录：{message}',
      musicReasonBusy: '文件正在被桌宠播放，先换一首再删。',
      musicReasonRunning: '桌宠正在补全歌曲，等它下完再添加。',
      musicReasonUnknown: '这条记录找不到了，刷新一下。',
      musicReadFailed: '读不到音乐库：{message}',
      musicPreferenceFailed: '本机没记住这个选择，稍后再试。',
      pixels: '{value} px',
      percent: '{value}%',
      seconds: '{value} 秒',
      milliseconds: '{value} 毫秒',
      unavailable: '当前连接不保存设置，改不了。',
      saved: '已保存',
      failed: '保存失败，已回到上次的值。',
      gitTab: 'Git 改动',
      favoritesTab: '网站导航',
      favoritesSearch: '搜索标题、网址、备注、标签',
      favoritesAll: '全部',
      favoritesUngrouped: '未分组',
      favoritesEmpty: '还没有网站。点右上角「＋ 添加网站」加一个。',
      favoritesNoMatch: '没有匹配的网站。',
      favoritesCount: '{shown} / {total}',
      favoritesAdd: '＋ 添加网站',
      favoritesEdit: '编辑',
      favoritesDelete: '删除',
      favoritesDeleteConfirm: '删除「{title}」？',
      favoritesPinned: '置顶',
      favoritesFormAdd: '添加网站',
      favoritesFormEdit: '编辑网站',
      favoritesUrl: '网址',
      favoritesUrlPlaceholder: 'https://',
      favoritesTitle: '标题',
      favoritesTitlePlaceholder: '留空就用域名',
      favoritesGroup: '分组',
      favoritesGroupPlaceholder: '留空就是未分组',
      favoritesTags: '标签',
      favoritesTagsPlaceholder: '用空格或逗号分隔',
      favoritesNotes: '备注',
      favoritesNotesPlaceholder: '可以写 Markdown',
      favoritesPin: '置顶',
      favoritesCancel: '取消',
      favoritesSave: '保存',
      favoritesSaving: '保存中…',
      favoritesLoadFailed: '网站库读不出来：{message}',
      favoritesSaveFailed: '保存失败：{message}',
      favoritesStale: '库已经被别处改过了，刷新后再改。',
      favoritesReload: '重新读取',
      favoritesNeedUrl: '网址不能为空。',
      gitChanges: '未提交的改动',
      gitCommits: '最近提交',
      gitAuthorFilter: '按作者筛选',
      gitAuthorAll: '全部作者',
      gitAuthorOption: '{name}（{count}）',
      gitMore: '加载更多',
      gitMoreLoading: '加载中…',
      gitMoreRetry: '重试',
      gitMoreFailed: '加载更多失败：{message}',
      gitRefresh: '刷新',
      gitPull: '拉取',
      gitPulling: '拉取中…',
      gitPulled: '已拉取',
      gitUpToDate: '已是最新',
      gitRemoteChecking: '检查中…',
      gitRemoteCurrent: '已是最新',
      gitRemoteBehind: '{count} 个提交待拉取',
      gitRemoteDiverged: '已分叉 · {count} 个待拉取',
      gitRemoteNoUpstream: '未跟踪上游',
      gitRemoteDetached: 'detached HEAD',
      gitRemoteUnknown: '远端状态未知',
      gitRemoteFailed: '远端状态检查失败：{message}',
      gitPullDetached: '当前处于 detached HEAD，无法拉取',
      gitPullNoUpstream: '当前分支没有上游分支，无法拉取',
      gitPullTimedOut: '拉取超时，请检查网络后重试',
      gitPullFailed: '拉取失败：{message}',
      gitLoading: '读取中…',
      gitStaged: '已暂存',
      gitPickAll: '全选',
      gitPickFile: '选中 {path}',
      gitSelect: '选择',
      gitSelectExit: '取消选择',
      gitDiscard: '丢弃改动',
      gitDiscardCount: '丢弃 {count} 项',
      gitDiscarding: '丢弃中…',
      gitDiscardConfirm: '丢弃选中的 {count} 个改动？工作区里的修改会永久丢失，未跟踪的新文件会被删除，已暂存的改动会被撤回',
      gitDiscardYes: '确认丢弃',
      gitDiscardCancel: '取消',
      gitDiscarded: '已丢弃 {count} 个改动。',
      gitDiscardedClean: '另有 {count} 个已经没有改动了。',
      gitDiscardFailed: '丢弃失败：{message}',
      gitBranch: '分支 {name}',
      gitEmptyChanges: '没有未提交的改动。',
      gitEmptyCommits: '还没有提交记录。',
      gitEmptyAuthor: '这个作者没有提交记录。',
      gitNoCwd: '这个会话还没有工作目录，读不到 Git 状态。',
      gitNoDir: '工作目录已经不在，读不到 Git 状态。',
      gitNoGit: '找不到 git 命令，确认它在 PATH 里再刷新。',
      gitNotARepo: '工作目录不在 Git 仓库里。',
      gitFailed: '读取失败：{message}',
      gitUntracked: '新增',
      gitModified: '修改',
      gitAdded: '新增',
      gitDeleted: '删除',
      gitRenamed: '重命名',
      gitCopied: '复制',
      gitConflicted: '冲突',
      gitTypeChanged: '类型变更',
      gitUnknown: '变更',
      gitCommitAndPush: '提交并推送',
      gitSending: '发送中…',
      gitSent: '已发送',
      gitQueued: '已排队',
      gitSendNoChannel: '这个会话当前没有输入通道，这句话发不出去。',
      gitSendFailed: '发送失败：{message}',
      gitDiffHint: '单击选中，双击查看改动详情',
      gitDiffBack: '返回',
      gitDiffLoading: '读取差异中…',
      gitDiffEmpty: '这个文件没有可显示的差异。',
      gitDiffTruncated: '差异太长，只显示开头一部分。',
      gitCommitHint: '双击查看这次提交涉及的文件',
      gitCommitLoading: '读取文件列表中…',
      gitCommitFiles: '{count} 个文件',
      gitCommitEmpty: '这次提交没有改动文件。',
      // 听歌模式：覆盖 DSH 窗口的全屏壁纸，柱子跟着桌宠自己的播放电平跳。
      listeningPlay: '播放',
      listeningPause: '暂停',
      listeningPrev: '上一首',
      listeningNext: '下一首',
      listeningEmpty: '还没有正在播放的歌',
      listeningFullscreen: '全屏',
      listeningExitFullscreen: '退出全屏',
      listeningHint: 'Esc 退出 · 空格 播放/暂停 · ←/→ 切歌',
    }

    const en = {
      title: 'Desktop pet',
      summary: 'The pixel pet on your desktop; its size and translucency are set here.',
      enable: 'Enable the pet',
      enableHint: 'Turning this off ends the pet process; turning it back on starts one.',
      size: 'Size',
      sizeHint: 'Window edge; the pet shows fully while the pointer is over it.',
      translucent: 'Translucent while idle',
      translucentHint: 'Half transparent until the pointer reaches it.',
      opacity: 'Translucency',
      opacityHint: 'Lower is more transparent.',
      topmost: 'Always on top',
      topmostHint: 'Keeps the pet above other windows.',
      click: 'Clicking the pet',
      clickToggle: 'Tuck / restore DSH',
      clickMinimize: 'Minimize DSH only',
      clickNone: 'Do nothing',
      clickHint: 'What a click performs — a press that did not move the window.',
      autoHide: 'Tuck DSH away behind another app',
      autoHideHint: 'Tucks DSH away while it is still on screen but another application is in front of it; DSH itself in front is never tucked away. Zero seconds tucks it the moment it goes behind.',
      autoHideSeconds: 'Tuck away after going behind',
      alertNotice: 'Remind me when a task waits for an answer',
      alertNoticeHint: 'When a task is waiting for your answer, the pet shows a notice above itself and plays a short sound.',
      pageMenu: 'Pet menu on a blank right-click',
      pageMenuHint: 'A right-click on a blank spot of the DSH page opens the pet\'s menu; text fields, selected text, and DSH\'s own menus are left alone.',
      pace: 'Animation pace',
      paceHint: 'Milliseconds each frame stays on screen.',
      advanced: 'More',
      happyMs: 'Happy for',
      happyHint: 'How long a finished task keeps it happy before it idles again.',
      boredEvery: 'Boredom interval',
      boredHint: 'While the agent is idle, how often a bored interruption comes around (mouse movement does not postpone it).',
      boredMs: 'Boredom duration',
      sleepAfter: 'Asleep after',
      sleepHint: 'While DSH is on screen: pointer, keyboard, and dragging the pet all count as activity, and any of them wakes it.',
      hiddenSleep: 'Asleep after tucking DSH',
      hiddenSleepHint: 'Tucked away, only dragging the pet counts; showing DSH again — or clicking the pet — wakes it at once.',
      pollMs: 'State sampling',
      pollMsHint: 'How often the host reads agent state.',
      shotDir: 'Screenshot folder',
      shotDirHint: 'Where the right-click menu\'s screenshots are written; leave it empty for the plugin\'s own little-icon/shots directory.',
      shotDirPlaceholder: 'Empty = the default location',
      shotDirBrowse: 'Browse…',
      videoClipDir: 'Video clip folder',
      videoClipDirHint: 'Where Special → Video clip saves its clips; that window also remembers its own last folder, so leaving this empty keeps using that one.',
      videoClipDirPlaceholder: 'e.g. D:\\AI\\AI-Anim\\Video',
      recordDir: 'Recording folder',
      recordDirHint: 'Where Special → Screen recording writes its MP4 files; leave it empty for the plugin\'s own little-icon/recordings directory.',
      recordDirPlaceholder: 'e.g. D:\\AI\\Tmp\\record',
      music: 'Music',
      musicHint: 'The right-click menu plays it under "Music": play, pause, and next all happen in the pet process, so it keeps playing while DSH is tucked away. Only the Bilibili links are kept here; the audio is downloaded into the folder below and never into the repository. Moving that folder does not move what is already downloaded — fill the new one in again.',
      musicDir: 'Music folder',
      musicDirHint: 'Where the audio files go; leave it empty for DSH\'s own little-icon/music. A folder inside the repository is ignored in favour of the default one, because those files would be committed with the links.',
      musicDirPlaceholder: 'Empty = DSH\'s own little-icon/music',
      musicVolume: 'Volume',
      musicVolumeHint: 'What the pet plays at; it stays on this machine and never travels in the settings file.',
      groupPet: 'The pet',
      groupMusic: 'Music',
      groupLook: 'Appearance',
      groupBehavior: 'Behaviour',
      groupShot: 'Screenshots and video',
      musicPlaylist: 'Playlist',
      musicPlaylistHint: 'Which playlist the pet plays. One link is one playlist; All plays every song in the library. Only this machine; it does not travel with the settings file.',
      musicPlaylistAll: 'All ({count} playlists)',
      musicPlaylistAllValue: 'All',
      musicPlaylistOption: '{title} ({count} songs)',
      musicShuffle: 'Shuffle',
      musicShuffleHint: 'When ticked, the next song is drawn from the chosen playlist rather than being the next in line. Only this machine; it does not travel with the settings file.',
      musicDuck: 'Step aside for other audio',
      musicDuckHint: 'The pet reads the audio sessions on the default output device itself: while another application is playing there (for about a second), the music steps aside, and it comes back once that application has gone quiet. A pause you asked for is not touched.',
      musicDuckMode: 'How it steps aside',
      musicDuckModeHint: 'Fade slides the volume down over a second and back up, with the music never stopping; pause stops where it is and carries on from the same place.',
      musicDuckFade: 'Fade the volume down',
      musicDuckPause: 'Pause playback',
      musicDuckLevel: 'Fade down to',
      musicDuckLevelHint: 'What is left of the volume above once the fade lands. Zero slides it out of hearing while it keeps playing, so coming back needs no seeking.',
      musicDuckHold: 'Come back after silence',
      musicDuckHoldHint: 'How long the other application has to stay quiet before the pet plays on. Too small and the gap between two videos becomes a stutter.',
      musicAddPlaceholder: 'Paste a Bilibili link (a BV id, an av id, or a b23.tv address)',
      musicAdd: 'Add',
      musicAdding: 'Resolving and downloading…',
      musicAdded: 'Added: {title}',
      musicSetAdded: 'Added {count} songs; use Download missing to fetch them',
      musicSetCount: '{count} songs · {ready} here',
      musicSetOpen: 'Show songs',
      musicSetClose: 'Hide songs',
      musicSetRemove: 'Remove the set',
      musicSetRemoveFiles: 'Remove the set ({count} files)',
      musicSetRemovePartial: '{count} files were left in place (one may be playing).',
      musicAlready: 'That link is already in the list.',
      musicList: 'Songs',
      musicListEmpty: 'No links yet. Paste a Bilibili video address and its audio is downloaded as a file.',
      musicMissing: 'not downloaded',
      musicReady: 'downloaded',
      musicDownloading: 'downloading',
      musicFailed: 'download failed',
      musicRemove: 'Remove',
      musicRemoveHint: 'Also deletes the downloaded file on this machine',
      musicSync: 'Download missing ({count})',
      musicSyncing: 'Downloading: {done}/{total}',
      musicSyncNone: 'Nothing is missing',
      musicSyncRunning: 'A fill-in is already running; try again after it finishes.',
      musicNotPlaying: 'The pet is not playing anything',
      musicPlaying: 'Now playing: {title}',
      musicPaused: 'Paused: {title}',
      musicDucked: 'Paused while another app plays: {title}',
      musicDuckedFade: 'Turned down while another app plays: {title}',
      musicPlay: 'Play',
      musicPause: 'Pause',
      musicNext: 'Next',
      musicPrev: 'Previous',
      musicCount: '{count} playable',
      musicExtras: 'These files are on this machine without a link — most likely a link was removed and its file stayed.',
      musicExtrasRemove: 'Delete file',
      musicWarnInsideCheckout: 'This folder is inside the repository, so the downloaded audio would be committed; it is ignored and the default folder is used instead.',
      musicWarnUnwritable: 'This folder cannot be created or written to, so downloads would fail; pick one that can.',
      musicReasonEmpty: 'The link is empty.',
      musicReasonUnrecognized: 'That link was not recognized; only a Bilibili BV/av id or a b23.tv address works.',
      musicReasonVideo: 'The video could not be read ({message}).',
      musicReasonAudio: 'The audio stream could not be read ({message}).',
      musicReasonNoAudio: 'That video carries no audio stream; try another one.',
      musicReasonNetwork: 'The network request failed: {message}',
      musicReasonWrite: 'The audio could not be written into the music folder: {message}',
      musicReasonBusy: 'The pet is playing that file; switch song and remove it again.',
      musicReasonRunning: 'The pet is filling the library in; try again once it finishes.',
      musicReasonUnknown: 'That entry is gone; refresh the card.',
      musicReadFailed: 'The library could not be read: {message}',
      musicPreferenceFailed: 'This machine could not keep that choice; try again.',
      pixels: '{value} px',
      percent: '{value}%',
      seconds: '{value} s',
      milliseconds: '{value} ms',
      unavailable: 'This connection keeps no settings, so they cannot be changed.',
      saved: 'Saved',
      failed: 'Save failed; the previous value is back.',
      gitTab: 'Git changes',
      favoritesTab: 'Site list',
      favoritesSearch: 'Search titles, addresses, notes, tags',
      favoritesAll: 'All',
      favoritesUngrouped: 'Ungrouped',
      favoritesEmpty: 'No sites yet. Add one with “+ Add site”.',
      favoritesNoMatch: 'No matching site.',
      favoritesCount: '{shown} / {total}',
      favoritesAdd: '+ Add site',
      favoritesEdit: 'Edit',
      favoritesDelete: 'Delete',
      favoritesDeleteConfirm: 'Delete “{title}”?',
      favoritesPinned: 'Pinned',
      favoritesFormAdd: 'Add a site',
      favoritesFormEdit: 'Edit site',
      favoritesUrl: 'Address',
      favoritesUrlPlaceholder: 'https://',
      favoritesTitle: 'Title',
      favoritesTitlePlaceholder: 'Blank uses the host',
      favoritesGroup: 'Folder',
      favoritesGroupPlaceholder: 'Blank is ungrouped',
      favoritesTags: 'Tags',
      favoritesTagsPlaceholder: 'Separated by spaces or commas',
      favoritesNotes: 'Note',
      favoritesNotesPlaceholder: 'Markdown is allowed',
      favoritesPin: 'Pin to the top',
      favoritesCancel: 'Cancel',
      favoritesSave: 'Save',
      favoritesSaving: 'Saving…',
      favoritesLoadFailed: 'The library could not be read: {message}',
      favoritesSaveFailed: 'Save failed: {message}',
      favoritesStale: 'The library changed elsewhere; reload before editing.',
      favoritesReload: 'Reload',
      favoritesNeedUrl: 'An address is required.',
      gitChanges: 'Uncommitted changes',
      gitCommits: 'Recent commits',
      gitAuthorFilter: 'Filter by author',
      gitAuthorAll: 'All authors',
      gitAuthorOption: '{name} ({count})',
      gitMore: 'Load more',
      gitMoreLoading: 'Loading…',
      gitMoreRetry: 'Retry',
      gitMoreFailed: 'Could not load more: {message}',
      gitRefresh: 'Refresh',
      gitPull: 'Pull',
      gitPulling: 'Pulling…',
      gitPulled: 'Pulled',
      gitUpToDate: 'Up to date',
      gitRemoteChecking: 'Checking…',
      gitRemoteCurrent: 'Up to date',
      gitRemoteBehind: '{count} to pull',
      gitRemoteDiverged: 'Diverged · {count} to pull',
      gitRemoteNoUpstream: 'No upstream',
      gitRemoteDetached: 'detached HEAD',
      gitRemoteUnknown: 'Remote status unknown',
      gitRemoteFailed: 'Could not check the remote: {message}',
      gitPullDetached: 'The repository is on a detached HEAD, so it cannot pull.',
      gitPullNoUpstream: 'The current branch has no upstream to pull from.',
      gitPullTimedOut: 'The pull timed out; check the network and try again.',
      gitPullFailed: 'Could not pull: {message}',
      gitLoading: 'Reading…',
      gitStaged: 'staged',
      gitPickAll: 'Select all',
      gitPickFile: 'Select {path}',
      gitSelect: 'Select',
      gitSelectExit: 'Cancel selection',
      gitDiscard: 'Discard',
      gitDiscardCount: 'Discard {count}',
      gitDiscarding: 'Discarding…',
      gitDiscardConfirm: 'Discard the {count} selected changes? The working-tree edits are lost for good, untracked files are deleted, and staged changes are unstaged',
      gitDiscardYes: 'Discard them',
      gitDiscardCancel: 'Cancel',
      gitDiscarded: 'Discarded {count} changes.',
      gitDiscardedClean: '{count} more had no change left.',
      gitDiscardFailed: 'Could not discard: {message}',
      gitBranch: 'branch {name}',
      gitEmptyChanges: 'No uncommitted changes.',
      gitEmptyCommits: 'No commits yet.',
      gitEmptyAuthor: 'No commits by this author.',
      gitNoCwd: 'This session has no working directory yet, so there is no Git state to read.',
      gitNoDir: 'The working directory is gone, so there is no Git state to read.',
      gitNoGit: 'The git command was not found; make sure it is on PATH and refresh.',
      gitNotARepo: 'The working directory is not inside a Git repository.',
      gitFailed: 'Could not read the repository: {message}',
      gitUntracked: 'new',
      gitModified: 'modified',
      gitAdded: 'added',
      gitDeleted: 'deleted',
      gitRenamed: 'renamed',
      gitCopied: 'copied',
      gitConflicted: 'conflicted',
      gitTypeChanged: 'type changed',
      gitUnknown: 'changed',
      gitCommitAndPush: 'Commit and push',
      gitSending: 'Sending…',
      gitSent: 'Sent',
      gitQueued: 'Queued',
      gitSendNoChannel: 'This session has no input channel right now, so the message cannot be sent.',
      gitSendFailed: 'Could not send: {message}',
      gitDiffHint: 'Click to select, double-click to see the diff',
      gitDiffBack: 'Back',
      gitDiffLoading: 'Reading the diff…',
      gitDiffEmpty: 'This file has no diff to show.',
      gitDiffTruncated: 'The diff is long, so only its beginning is shown.',
      gitCommitHint: 'Double-click to see the files this commit touched',
      gitCommitLoading: 'Reading the file list…',
      gitCommitFiles: '{count} files',
      gitCommitEmpty: 'This commit changed no files.',
      // The listening mode: the DSH window covered by the desktop wallpaper, with
      // bars that follow the pet's own playback level.
      listeningPlay: 'Play',
      listeningPause: 'Pause',
      listeningPrev: 'Previous',
      listeningNext: 'Next',
      listeningEmpty: 'Nothing is playing yet',
      listeningFullscreen: 'Fullscreen',
      listeningExitFullscreen: 'Exit fullscreen',
      listeningHint: 'Esc exits · Space play/pause · Left/Right songs',
    }

    /** Input types whose right-click is not the field's own editing menu. */
    const NON_TEXT_INPUT_TYPES = new Set([
      'button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit',
    ])

    /**
     * Whether a right-click landed in something that edits text, where the
     * application's own menu — undo, cut, paste — is what the person expects.
     * @param node - the event's target.
     * @returns whether the target is a text field or editable content.
     */
    const isEditableTarget = (node) => {
      if (!(node instanceof Element)) return false
      if (node.isContentEditable) return true
      const field = node.closest('input, textarea')
      if (field === null) return false
      if (field.tagName === 'TEXTAREA') return true
      return !NON_TEXT_INPUT_TYPES.has((field.getAttribute('type') ?? 'text').toLowerCase())
    }

    /**
     * Whether text is selected, which the application's own menu answers with
     * Copy. Both halves count: a selection in the page, and one inside a field.
     * @returns whether anything is selected.
     */
    const hasTextSelection = () => {
      const selection = window.getSelection()
      if (selection !== null && selection.toString() !== '') return true
      const active = document.activeElement
      if (!(active instanceof HTMLInputElement) && !(active instanceof HTMLTextAreaElement)) return false
      try {
        return active.selectionStart !== active.selectionEnd
      } catch {
        // An input type that has no selection (number, email) throws rather than
        // answering, and nothing is selected in one.
        return false
      }
    }

    /** Insert the card stylesheet once per document. */
    function injectStyles() {
      if (typeof document === 'undefined' || document.getElementById('dsh-little-icon-style') !== null) return
      const style = document.createElement('style')
      style.id = 'dsh-little-icon-style'
      style.textContent = [
        '.dli-page{display:flex;flex-direction:column;gap:16px;max-width:560px;',
        'color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;}',
        '.dli-row{display:flex;flex-direction:column;gap:6px;}',
        '.dli-head{display:flex;align-items:center;gap:8px;}',
        // Neither half of a row may be squeezed: a flex item that is allowed to shrink
        // wraps one character per line, which is what a Chinese label then does.
        '.dli-label{font-weight:600;flex:0 0 auto;white-space:nowrap;}',
        '.dli-value{margin-left:auto;flex:0 0 auto;white-space:nowrap;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;}',
        '.dli-hint{color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px;}',
        '.dli-slider{width:100%;}',
        '.dli-row[data-disabled="true"]{opacity:.5;}',
        '.dli-select{background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.12));',
        'color:inherit;border:1px solid rgba(127,127,127,.35);border-radius:6px;padding:4px 8px;font:inherit;}',
        '.dli-path{display:flex;gap:8px;align-items:center;}',
        '.dli-text{flex:1 1 auto;min-width:0;background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.12));',
        'color:inherit;border:1px solid rgba(127,127,127,.35);border-radius:6px;padding:4px 8px;font:inherit;}',
        '.dli-button{flex:0 0 auto;background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.12));',
        'color:inherit;border:1px solid rgba(127,127,127,.35);border-radius:6px;padding:4px 10px;font:inherit;',
        'cursor:pointer;}',
        '.dli-button:disabled{cursor:default;opacity:.5;}',
        // Music: one line for what the pet is playing and its transport buttons, one
        // for the link being added, then one row per link — its title, the state of
        // this machine's copy, and the button that removes both.
        '.dli-music{display:flex;flex-direction:column;gap:8px;}',
        '.dli-music-now{display:flex;align-items:center;gap:8px;}',
        '.dli-music-now .dli-music-title{flex:1 1 auto;min-width:0;overflow:hidden;',
        'text-overflow:ellipsis;white-space:nowrap;}',
        '.dli-music-add{display:flex;gap:8px;align-items:center;}',
        '.dli-music-row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:8px;align-items:center;}',
        '.dli-music-set{display:flex;flex-direction:column;gap:6px;padding-top:8px;',
        'border-top:0.5px solid rgba(127,127,127,.25);}',
        '.dli-music-set .dli-music-name{font-weight:600;}',
        '.dli-music-set-buttons{display:flex;gap:6px;}',
        '.dli-music-row-child{padding-left:14px;}',
        '.dli-music-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
        '.dli-music-state{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;}',
        '.dli-music-state[data-state="ready"]{color:var(--dsw-alias-state-success-primary);}',
        '.dli-music-state[data-state="failed"]{color:var(--dsw-alias-state-error-primary);}',
        '.dli-music-foot{display:flex;align-items:center;gap:8px;}',
        '.dli-music-foot .dli-hint{flex:1 1 auto;min-width:0;}',
        '.dli-music-extras{display:flex;flex-direction:column;gap:6px;padding-top:8px;',
        'border-top:0.5px solid rgba(127,127,127,.25);}',
        '.dli-music-warning{color:var(--dsw-alias-state-warn-label);font-size:11px;line-height:16px;}',
        '.dli-music-message{min-height:16px;}',
        '.dli-details{padding-top:14px;border-top:0.5px solid rgba(127,127,127,.28);}',
        '.dli-details summary{cursor:pointer;color:var(--dsw-alias-label-secondary);}',
        '.dli-section{display:flex;flex-direction:column;gap:6px;margin-top:2px;padding-top:14px;',
        'border-top:0.5px solid rgba(127,127,127,.28);}',
        // The card already starts below a divider of its own; the first group's rule would
        // be a second line in the same place.
        '.dli-section:first-child{border-top:0;padding-top:0;margin-top:0;}',
        '.dli-section-head{display:flex;align-items:baseline;gap:8px;}',
        '.dli-section-head .dli-hint{flex:1 1 auto;min-width:0;}',
        // A group's name is a heading: larger than the rows under it, and it never shares
        // its width with the hint beside it.
        '.dli-section-title{font-size:15px;font-weight:600;letter-spacing:.01em;flex:0 0 auto;',
        'white-space:nowrap;color:var(--dsw-alias-label-primary);}',
        '.dli-grid{display:flex;flex-direction:column;gap:14px;padding-top:12px;}',
        '.dli-status{font-size:11px;color:var(--dsw-alias-label-secondary);min-height:16px;}',
        '.dli-git{display:flex;flex:1 1 auto;flex-direction:column;gap:8px;height:100%;min-height:0;',
        'color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;}',
        '.dli-git-bar{display:flex;flex:0 0 auto;align-items:center;gap:8px;min-height:28px;}',
        '.dli-git-route{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;',
        'color:var(--dsw-alias-label-secondary);font-size:11px;}',
        '.dli-git-branch{flex:0 0 auto;font-size:11px;padding:1px 8px;border-radius:999px;',
        'background:rgba(127,127,127,.14);}',
        // One button for the whole page: the toolbar, the changes heading, the row
        // selection mode adds, and the confirm line all carry the same shape and
        // take their size from where they sit, so a control reads as the same kind
        // of thing wherever it appears.
        '.dli-git-refresh,.dli-git-pull,.dli-git-select,.dli-git-discard,',
        '.dli-git-confirm-yes,.dli-git-confirm-no{flex:0 0 auto;font:inherit;color:inherit;cursor:pointer;',
        'background:transparent;border:1px solid rgba(127,127,127,.35);border-radius:6px;padding:2px 10px;}',
        '.dli-git-refresh{margin-left:auto;}',
        '.dli-git-refresh:disabled,.dli-git-pull:disabled{opacity:.5;cursor:default;}',
        '.dli-git-send{flex:0 0 auto;font:inherit;color:inherit;cursor:pointer;padding:2px 12px;',
        'background:rgba(127,127,127,.18);border:1px solid rgba(127,127,127,.4);border-radius:6px;}',
        '.dli-git-send:disabled{opacity:.5;cursor:default;}',
        '.dli-git-send[data-sent="true"]{color:#3fb950;border-color:rgba(63,185,80,.5);background:rgba(63,185,80,.12);}',
        // Two columns side by side, stacked once the pane is too narrow to hold
        // both: a fixed split would leave one of them unreadable in a small pane.
        // Tracks divide the height between the columns, so each list keeps its
        // own scrollport; a wrapping flex line is sized by its items instead,
        // which leaves both columns taller than the pane with nothing to scroll.
        '.dli-git-cols{display:grid;flex:1 1 auto;gap:12px;min-height:0;',
        'grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));grid-auto-rows:minmax(0,1fr);}',
        '.dli-git-col{display:flex;flex-direction:column;min-width:0;min-height:0;',
        'border:1px solid rgba(127,127,127,.25);border-radius:8px;overflow:hidden;}',
        '.dli-git-head{display:flex;align-items:center;gap:8px;padding:6px 10px;',
        'border-bottom:0.5px solid rgba(127,127,127,.25);}',
        '.dli-git-title{font-weight:600;}',
        '.dli-git-remote{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
        'font-size:11px;line-height:18px;padding:0 6px;border-radius:999px;',
        'color:var(--dsw-alias-label-secondary);background:rgba(127,127,127,.14);}',
        '.dli-git-remote[data-tone="success"]{color:var(--dsw-alias-state-success-primary);',
        'background:var(--dsw-alias-state-success-tertiary);}',
        '.dli-git-remote[data-tone="warn"]{color:var(--dsw-alias-state-warn-label);',
        'background:var(--dsw-alias-state-warn-tertiary);}',
        '.dli-git-remote[data-tone="error"]{color:var(--dsw-alias-state-error-primary);',
        'background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent);}',
        '.dli-git-count{margin-left:auto;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;}',
        // The author filter sits on its own row under the heading rather than
        // beside it: the heading already carries the title, the upstream badge,
        // and the count, and a control wedged among them is unreadable in a
        // narrow column.
        '.dli-git-filter{display:flex;flex:0 0 auto;align-items:center;gap:6px;padding:6px 10px;',
        'border-bottom:0.5px solid rgba(127,127,127,.25);}',
        '.dli-git-author{flex:1 1 auto;min-width:0;font:inherit;font-size:12px;color:inherit;',
        'background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.12));border:1px solid rgba(127,127,127,.35);',
        'border-radius:6px;padding:2px 6px;cursor:pointer;}',
        '.dli-git-list{flex:1 1 auto;min-height:0;overflow:auto;padding:4px 0;}',
        // The end of the list is also the way to the next page: the row stays
        // inside the scrollport, so scrolling to it is what asks for more.
        '.dli-git-more{display:flex;flex-direction:column;align-items:center;gap:4px;padding:6px 10px;}',
        '.dli-git-more-button{font:inherit;font-size:12px;color:inherit;cursor:pointer;padding:2px 12px;',
        'background:transparent;border:1px solid rgba(127,127,127,.35);border-radius:6px;}',
        '.dli-git-more-button:disabled{opacity:.5;cursor:default;}',
        '.dli-git-more-note{color:var(--dsw-alias-label-secondary);font-size:11px;text-align:center;}',
        '.dli-git-row{display:flex;align-items:center;gap:6px;padding:2px 10px;}',
        '.dli-git-row:hover{background:rgba(127,127,127,.10);}',
        // A picked row is one that "discard" would act on, so it carries the
        // warning treatment rather than the neutral hover fill.
        '.dli-git-row[data-picked="true"]{background:rgba(248,81,73,.12);}',
        '.dli-git-pick{flex:0 0 auto;margin:0;cursor:pointer;}',
        // The column is a listing by default; one button in its heading — the same
        // button the toolbar carries — turns the boxes on, and the row that then
        // appears under the heading is what they lead to. That row wraps rather
        // than squeezing, because a narrow Sidebar is the normal case and the
        // three controls do not fit on one line there.
        '.dli-git-picks{flex-wrap:wrap;row-gap:6px;}',
        '.dli-git-pick-label{display:flex;flex:0 0 auto;align-items:center;gap:4px;cursor:pointer;}',
        '.dli-git-picks .dli-git-discard{margin-left:auto;}',
        // The one action here that throws work away wears the page's button with a
        // danger color rather than a second shape of its own.
        '.dli-git-discard{color:#f85149;border-color:rgba(248,81,73,.45);}',
        '.dli-git-discard:disabled{color:inherit;border-color:rgba(127,127,127,.35);opacity:.5;cursor:default;}',
        // Discarding cannot be undone, so the one click arms and the second one
        // performs: the line under the toolbar says what is about to go.
        '.dli-git-confirm{display:flex;flex:0 0 auto;align-items:center;gap:8px;padding:6px 10px;',
        'font-size:12px;line-height:18px;border-radius:8px;color:var(--dsw-alias-state-error-primary);',
        'background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent);',
        'border:1px solid rgba(248,81,73,.35);}',
        '.dli-git-confirm-text{flex:1 1 auto;min-width:0;}',
        '.dli-git-confirm-yes{color:#f85149;border-color:rgba(248,81,73,.5);background:rgba(248,81,73,.12);}',
        '.dli-git-confirm-no{color:var(--dsw-alias-label-primary);}',
        '.dli-git-badge{flex:0 0 auto;font-size:11px;padding:0 5px;border-radius:4px;',
        'color:var(--dsw-alias-label-secondary);background:rgba(127,127,127,.16);}',
        '.dli-git-badge-new{color:#3fb950;}',
        '.dli-git-badge-modified{color:#d29922;}',
        '.dli-git-badge-deleted{color:#f85149;}',
        '.dli-git-badge-moved{color:#58a6ff;}',
        '.dli-git-badge-conflict{color:#f85149;}',
        '.dli-git-path{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;}',
        '.dli-git-staged{flex:0 0 auto;margin-left:auto;font-size:11px;color:var(--dsw-alias-label-secondary);}',
        '.dli-git-commit{display:flex;flex-direction:column;gap:2px;padding:5px 10px;}',
        '.dli-git-commit:hover{background:rgba(127,127,127,.10);}',
        '.dli-git-commit+.dli-git-commit{border-top:0.5px solid rgba(127,127,127,.18);}',
        // The message wraps rather than trailing off: it leads the row, and the
        // column is too narrow to show a full subject on one line.
        '.dli-git-subject{overflow-wrap:anywhere;}',
        '.dli-git-hash{font-size:11px;color:var(--dsw-alias-label-secondary);',
        'font-family:ui-monospace,SFMono-Regular,Consolas,monospace;}',
        '.dli-git-byline{color:var(--dsw-alias-label-secondary);font-size:11px;}',
        '.dli-git-note{margin:0;padding:8px 10px;color:var(--dsw-alias-label-secondary);}',
        // The detail behind a row takes the two columns' room: the question is
        // the same one — what changed — asked about one path or one commit.
        '.dli-git-detail{display:flex;flex:1 1 auto;flex-direction:column;gap:8px;min-height:0;}',
        '.dli-git-detail-head{display:flex;flex:0 0 auto;align-items:center;gap:8px;min-height:28px;}',
        '.dli-git-detail-back{flex:0 0 auto;font:inherit;color:inherit;cursor:pointer;padding:2px 10px;',
        'background:transparent;border:1px solid rgba(127,127,127,.35);border-radius:6px;}',
        '.dli-git-detail-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;}',
        '.dli-git-short{flex:0 0 auto;font-size:11px;padding:1px 8px;border-radius:999px;',
        'background:rgba(127,127,127,.14);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;}',
        // One commit's files, as rows rather than diff text, so it scrolls in the
        // page's own font; the diff below keeps its monospace instead.
        '.dli-git-detail-body{flex:1 1 auto;min-height:0;overflow:auto;padding:4px 0;',
        'border:1px solid rgba(127,127,127,.25);border-radius:8px;}',
        // A rename reads as the new path with where it came from beside it; the
        // source may be long, so it gives way to the path before it is cut off.
        '.dli-git-from{flex:0 1 auto;color:var(--dsw-alias-label-secondary);font-size:11px;',
        'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
        // The diff keeps its own line breaks and scrolls sideways rather than
        // wrapping: a wrapped line no longer says what the file's lines are.
        '.dli-git-diff-body{flex:1 1 auto;min-height:0;overflow:auto;padding:6px 0;',
        'border:1px solid rgba(127,127,127,.25);border-radius:8px;background:rgba(127,127,127,.06);',
        'font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;line-height:18px;}',
        '.dli-git-diff-line{white-space:pre;padding:0 10px;}',
        '.dli-git-diff-add{color:#3fb950;background:rgba(63,185,80,.12);}',
        '.dli-git-diff-del{color:#f85149;background:rgba(248,81,73,.12);}',
        '.dli-git-diff-hunk{color:#58a6ff;}',
        '.dli-git-diff-meta{color:var(--dsw-alias-label-secondary);}',
        // The listening mode covers this window rather than the desktop: the
        // wallpaper fills the page, the wash keeps the words readable on a bright
        // picture, and the ring is a canvas over both.
        '.dli-listen{position:fixed;inset:0;z-index:1600;overflow:hidden;background:#070b12;',
        'color:#eaf7ff;font-family:"Microsoft YaHei UI","PingFang SC",system-ui,sans-serif;}',
        '.dli-listen-image{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;',
        'opacity:.92;pointer-events:none;user-select:none;}',
        '.dli-listen-wash{position:absolute;inset:0;pointer-events:none;',
        'background:linear-gradient(180deg,rgba(4,8,16,.38) 0%,rgba(4,8,16,.72) 55%,rgba(3,6,12,.92) 100%);}',
        '.dli-listen-canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;}',
        '.dli-listen-words{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);',
        'display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;',
        'width:min(62vmin,720px);pointer-events:none;}',
        '.dli-listen-title{font-size:clamp(26px,5.4vmin,64px);font-weight:300;line-height:1.12;',
        'letter-spacing:.01em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%;}',
        '.dli-listen-artist{font-size:clamp(13px,1.8vmin,22px);color:rgba(218,236,246,.82);',
        'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%;}',
        '.dli-listen-track{position:relative;width:min(42vmin,460px);height:2px;margin-top:8px;',
        'border-radius:1px;background:rgba(255,255,255,.22);overflow:hidden;}',
        '.dli-listen-fill{position:absolute;left:0;top:0;bottom:0;background:rgba(120,232,255,.9);',
        'transition:width .25s linear;}',
        '.dli-listen-clock{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;',
        'font-size:clamp(11px,1.6vmin,16px);letter-spacing:.1em;color:rgba(214,234,244,.78);}',
        '.dli-listen-actions{position:absolute;left:50%;bottom:clamp(48px,7vmin,88px);',
        'transform:translateX(-50%);display:flex;gap:12px;pointer-events:auto;}',
        '.dli-listen-button{font:inherit;font-size:13px;color:#eaf7ff;cursor:pointer;',
        'padding:8px 16px;border-radius:999px;background:rgba(255,255,255,.10);',
        'border:1px solid rgba(255,255,255,.22);backdrop-filter:blur(12px);}',
        '.dli-listen-button:hover{background:rgba(120,232,255,.22);border-color:rgba(120,232,255,.5);}',
        '.dli-listen-hint{position:absolute;left:30px;bottom:26px;font-size:12px;letter-spacing:.02em;',
        'color:rgba(214,232,244,.55);pointer-events:none;}',
        // The Desktop caption strip is a bar above this page, owned by the preload:
        // the Application and Edit menus, and - in a windowed session - the window's
        // own caption buttons. The menus are DOM, so hiding them while the mode is
        // open lets the picture reach the top edge; the buttons are drawn by the
        // window above the page and only fullscreen drops them. Two rules, not one:
        // a browser that cannot evaluate `:has()` drops a whole selector list, and the
        // attribute is what the stage sets for itself.
        'html:has(.dli-listen) [data-windows-menu]{display:none!important;}',
        'html[data-dsh-listening] [data-windows-menu]{display:none!important;}',
        // ---- the website library panel ------------------------------------------
        // The cards follow the generated page's look, at the Sidebar's width: one
        // column of folders, a search box and the folder chips above it.
        '.dli-fav{display:flex;flex-direction:column;gap:10px;height:100%;min-height:0;',
        'color:var(--dsw-alias-label-primary);font-size:12.5px;line-height:18px;}',
        '.dli-fav-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}',
        '.dli-fav-bar .dli-text{flex:1 1 120px;min-width:0;}',
        '.dli-fav-count{color:var(--dsw-alias-label-secondary);font-size:11px;white-space:nowrap;}',
        '.dli-fav-chips{display:flex;flex-wrap:wrap;gap:5px;}',
        '.dli-fav-chip{padding:2px 9px;font:inherit;font-size:11.5px;cursor:pointer;',
        'color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.12));',
        'border:1px solid transparent;border-radius:999px;}',
        '.dli-fav-chip[data-on="true"]{color:#fff;background:var(--dsw-alias-brand-primary,#2b6cb0);}',
        '.dli-fav-list{display:flex;flex-direction:column;gap:12px;overflow:auto;min-height:0;padding-bottom:12px;}',
        '.dli-fav-group{display:flex;flex-direction:column;gap:6px;}',
        '.dli-fav-group>h3{margin:0;padding:2px 0;display:flex;align-items:center;gap:6px;font:inherit;',
        'font-size:11.5px;font-weight:600;color:var(--dsw-alias-label-secondary);background:none;border:0;cursor:pointer;}',
        '.dli-fav-fold{font-size:9px;}',
        '.dli-fav-tally{padding:0 6px;font-size:10.5px;border-radius:999px;',
        'background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.14));}',
        '.dli-fav-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:8px;',
        'margin:0;padding:0;list-style:none;}',
        '.dli-fav-card{position:relative;display:flex;flex-direction:column;gap:6px;padding:9px 10px;',
        'background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.08));border:1px solid rgba(127,127,127,.22);',
        'border-radius:10px;}',
        '.dli-fav-card:hover{border-color:var(--dsw-alias-brand-primary,#2b6cb0);}',
        '.dli-fav-hit{display:flex;gap:8px;align-items:center;min-width:0;color:inherit;text-decoration:none;}',
        '.dli-fav-icon{width:22px;height:22px;flex:0 0 auto;border-radius:6px;object-fit:contain;}',
        '.dli-fav-tile{width:22px;height:22px;flex:0 0 auto;display:grid;place-items:center;border-radius:6px;',
        'font-size:11px;font-weight:600;color:#fff;}',
        '.dli-fav-text{display:flex;flex-direction:column;min-width:0;}',
        '.dli-fav-name{font-weight:600;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;',
        '-webkit-line-clamp:2;-webkit-box-orient:vertical;}',
        '.dli-fav-host{color:var(--dsw-alias-label-secondary);font-size:11px;overflow:hidden;',
        'text-overflow:ellipsis;white-space:nowrap;}',
        '.dli-fav-marks{display:flex;flex-wrap:wrap;gap:4px;}',
        '.dli-fav-mark{padding:0 7px;font-size:10.5px;color:var(--dsw-alias-label-secondary);',
        'border:1px dashed rgba(127,127,127,.4);border-radius:999px;}',
        '.dli-fav-mark[data-pin="true"]{color:#fff;background:var(--dsw-alias-brand-primary,#2b6cb0);border:1px solid transparent;}',
        '.dli-fav-tools{position:absolute;top:5px;right:5px;display:flex;gap:3px;opacity:0;}',
        '.dli-fav-card:hover .dli-fav-tools,.dli-fav-card:focus-within .dli-fav-tools{opacity:1;}',
        '@media (hover:none){.dli-fav-tools{opacity:1;}}',
        '.dli-fav-tool{width:20px;height:20px;padding:0;display:grid;place-items:center;font-size:10px;',
        'line-height:1;cursor:pointer;color:var(--dsw-alias-label-secondary);',
        'background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.12));border:1px solid rgba(127,127,127,.3);',
        'border-radius:5px;}',
        '.dli-fav-tool:hover{color:inherit;border-color:var(--dsw-alias-brand-primary,#2b6cb0);}',
        '.dli-fav-form{display:flex;flex-direction:column;gap:8px;padding:10px 12px;',
        'background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.1));border:1px solid rgba(127,127,127,.3);',
        'border-radius:10px;}',
        '.dli-fav-form h3{margin:0;font-size:12.5px;}',
        '.dli-fav-form label{display:flex;flex-direction:column;gap:3px;font-size:11px;',
        'color:var(--dsw-alias-label-secondary);}',
        '.dli-fav-form input[type="text"],.dli-fav-form input[type="url"],.dli-fav-form textarea{',
        'background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.12));color:inherit;',
        'border:1px solid rgba(127,127,127,.35);border-radius:6px;padding:4px 8px;font:inherit;}',
        '.dli-fav-form textarea{resize:vertical;min-height:52px;}',
        '.dli-fav-form label.dli-fav-check{flex-direction:row;align-items:center;gap:6px;',
        'color:var(--dsw-alias-label-primary);}',
        '.dli-fav-actions{display:flex;justify-content:flex-end;gap:6px;}',
        '.dli-fav-error{color:var(--dsw-alias-state-error-primary);font-size:11px;margin:0;}',
      ].join('')
      document.head.appendChild(style)
    }

    /**
     * The heading of one group of settings: a hairline, the group's name, and what the
     * group is for. Nineteen rows in one column read as one setting each only until
     * they are grouped; this is the line that says where one group ends.
     * @param props - the group's name and its one-line explanation.
     * @returns the heading element.
     */
    function Section(props) {
      return h('div', { className: 'dli-section' },
        h('div', { className: 'dli-section-head' },
          h('span', { className: 'dli-section-title' }, props.title),
          props.hint === undefined ? null : h('span', { className: 'dli-hint' }, props.hint)))
    }

    /**
     * One labelled control row.
     * @param props - label, hint, formatted value, the control itself, and whether
     *   a switch sits on the label's own line.
     * @returns the row element.
     */
    function Row(props) {
      const label = h('span', { className: 'dli-label' }, props.label)
      const value = props.value === undefined ? null : h('span', { className: 'dli-value' }, props.value)
      return h('div', { className: 'dli-row', 'data-disabled': props.disabled === true ? 'true' : undefined },
        props.inline === true
          ? h('div', { className: 'dli-head' }, props.control, label, value)
          : h('div', { className: 'dli-head' }, label, value),
        props.inline === true ? null : props.control,
        props.text === undefined ? null : h('div', { className: 'dli-hint' }, props.text))
    }

    /**
     * One row per configured link, with whatever this machine has for it. The rows
     * come from the form, so adding or removing a link shows at once, and each one is
     * matched to the Host's answer by its own link text — which is the identity the
     * Host uses too, because one video has many spellings and only the pasted text
     * survives all of them.
     * @param library - the Host's view, or null before the first answer.
     * @param links - the configured links, in the configured order.
     * @returns the rows, and the files the Host found without a link.
     */
    function musicRows(library, links) {
      const known = Array.isArray(library?.entries) ? library.entries : []
      return {
        rows: links.map(link => known.find(entry => entry.link === link) ?? {
          link, id: '', state: 'unknown', title: '', owner: '', durationMs: 0, size: 0,
        }),
        extras: Array.isArray(library?.extras) ? library.extras : [],
      }
    }

    /**
     * The link rows folded into the playlists they came from: a hundred parts of one
     * video, or the episodes of one collection, are one line rather than a hundred. A
     * playlist of one stays a line, because a header above a single song is more to
     * read, not less.
     * @param rows - one row per link, in the configured order.
     * @returns one group per playlist, in the order its first row appeared.
     */
    function musicGroups(rows) {
      const groups = new Map()
      for (const row of rows) {
        // The playlist the Host recorded is what a person added; a row it has not
        // answered about yet falls back to the video its id names.
        const named = typeof row.playlist === 'string' && row.playlist !== ''
        const base = String(named ? row.playlist : row.id !== '' ? row.id : row.link)
          .replace(/-p\d+$/u, '')
        const group = groups.get(base)
        if (group !== undefined) group.rows.push(row)
        else groups.set(base, { base, title: String(row.playlistTitle ?? ''), rows: [row] })
      }
      return [...groups.values()]
    }

    /**
     * What a playlist is called in the card: the name the Host recorded — a collection's
     * own title, or the video's, which every part of it repeats with ` - <part>`
     * appended. One with nothing readable left falls back to the link it came from.
     * @param group - one `musicGroups` entry.
     * @returns the title, never empty.
     */
    function musicSetTitle(group) {
      const named = typeof group.title === 'string' ? group.title.trim() : ''
      if (named !== '') return named
      for (const row of group.rows) {
        const title = typeof row.title === 'string' ? row.title.trim() : ''
        if (title === '') continue
        // The FIRST separator, the same rule the Host names a playlist folder by: a
        // collection's parts repeat its name and then their own title, which may hold
        // more separators of its own.
        const cut = title.indexOf(' - ')
        return cut > 0 ? title.slice(0, cut) : title
      }
      return group.base
    }

    /**
     * Why a download did not happen, in the reader's words. The Host answers with a
     * reason and the message the service gave it, so the reason picks the sentence and
     * the message is shown inside it rather than instead of it.
     * @param t - bound translator.
     * @param result - the Host's answer.
     * @returns one line of copy.
     */
    function musicReasonText(t, result) {
      const message = typeof result?.message === 'string' ? result.message : ''
      switch (result?.reason) {
        case 'empty': return t('musicReasonEmpty')
        case 'running': return t('musicReasonRunning')
        case 'unrecognized': return t('musicReasonUnrecognized')
        case 'video': return t('musicReasonVideo', { message })
        case 'audio': return t('musicReasonAudio', { message })
        case 'no-audio': return t('musicReasonNoAudio')
        case 'network': return t('musicReasonNetwork', { message })
        case 'write': return t('musicReasonWrite', { message })
        case 'busy': return t('musicReasonBusy')
        case 'unknown': return t('musicReasonUnknown')
        default: return message
      }
    }

    /**
     * The music part of the pet's settings card.
     *
     * Three things live here because they are one decision each: the volume the pet
     * plays at, the playlist it plays, and whether it shuffles — all this machine's
     * own, stored beside the library rather than in the settings file — the folder
     * this machine downloads into (a config field, but machine-shaped — a path that
     * does not exist here is reported rather than obeyed), and the links themselves,
     * which are the part of the feature the repository carries. What this machine has
     * for each link comes from the Host, which is also where every download runs, so
     * the card never handles audio and never needs DSH to be in front.
     * @param props - `t`, editability, the form draft, the config writer, the slider
     *   factory the other rows use, and the directory picker.
     * @returns the section.
     */
    function MusicSection(props) {
      const { t, editable, draft, write, pickDirectory } = props
      const [library, setLibrary] = React.useState(null)
      const [busy, setBusy] = React.useState('')
      const [message, setMessage] = React.useState('')
      const [libraryError, setLibraryError] = React.useState('')
      const [link, setLink] = React.useState('')
      // A volume that is being dragged is shown at once and written once the drag
      // settles, the same way the settings sliders behave; the Host's answer clears it.
      const [volumeDraft, setVolumeDraft] = React.useState(undefined)
      const volumeTimer = React.useRef(undefined)
      // The same for the two step-aside sliders, keyed by the preference they write.
      const [duckDraft, setDuckDraft] = React.useState({})
      const duckTimer = React.useRef(undefined)
      // Which sets are unfolded. The songs are the detail behind a set's own line, so a
      // hundred-part video does not push everything else off the card.
      const [openSets, setOpenSets] = React.useState(() => ({}))

      /**
       * Read what the Host knows: the links' files, the sync, the pet's playing.
       * A read that fails after the card already has an answer says nothing — the
       * library it shows is still the last thing this machine knew, and replacing an
       * action's own message with "Failed to fetch" reads as that action failing.
       * Only a card that never got an answer reports one.
       * @param first - whether this is the card's first read.
       */
      const reload = async (first = false) => {
        try {
          const response = await fetch(MUSIC_PATH)
          if (!response.ok) throw new Error(String(response.status))
          setLibrary(await response.json())
          setLibraryError('')
        } catch (error) {
          if (first) setLibraryError(String(error?.message ?? error))
        }
      }

      React.useEffect(() => {
        let cancelled = false
        let seen = false
        const load = async () => {
          try {
            const response = await fetch(MUSIC_PATH)
            if (!response.ok) throw new Error(String(response.status))
            const payload = await response.json()
            if (cancelled) return
            seen = true
            setLibraryError('')
            setLibrary(payload)
          } catch (error) {
            if (!cancelled && !seen) setLibraryError(String(error?.message ?? error))
          }
        }
        void load()
        const timer = setInterval(() => { void load() }, MUSIC_POLL_MS)
        return () => { cancelled = true; clearInterval(timer); clearTimeout(volumeTimer.current); clearTimeout(duckTimer.current) }
      }, [])

      /**
       * Write one of this machine's listening choices on the Host. They are not
       * settings: the Host keeps them beside the library, and its answer carries what
       * it kept, so the card shows that without a second read.
       * @param patch - any of `volume`, `playlist`, `shuffle`, `duck`, `duckMode`,
       *   `duckLevel`, and `duckHoldSeconds`.
       */
      const savePreferences = async (patch) => {
        const params = new URLSearchParams()
        if (patch.volume !== undefined) params.set('volume', String(patch.volume))
        if (patch.playlist !== undefined) params.set('playlist', patch.playlist)
        if (patch.shuffle !== undefined) params.set('shuffle', String(patch.shuffle === true))
        if (patch.duck !== undefined) params.set('duck', String(patch.duck === true))
        if (patch.duckMode !== undefined) params.set('duckMode', patch.duckMode)
        if (patch.duckLevel !== undefined) params.set('duckLevel', String(patch.duckLevel))
        if (patch.duckHoldSeconds !== undefined) params.set('duckHoldSeconds', String(patch.duckHoldSeconds))
        try {
          const response = await fetch(`${MUSIC_PREFERENCES_PATH}?${params}`, { method: 'POST' })
          const answer = await response.json()
          if (answer?.ok !== true) throw new Error(String(answer?.reason ?? response.status))
          setLibrary((current) => current === null ? current : {
            ...current,
            volume: answer.volume,
            playlist: answer.playlist,
            shuffle: answer.shuffle,
            duck: answer.duck,
            duckMode: answer.duckMode,
            duckLevel: answer.duckLevel,
            duckHoldSeconds: answer.duckHoldSeconds,
          })
        } catch (error) {
          // The Host kept the old value, so the slider goes back to it rather than
          // showing a choice that was not written.
          if (patch.volume !== undefined) setVolumeDraft(undefined)
          if (patch.duckLevel !== undefined || patch.duckHoldSeconds !== undefined) setDuckDraft({})
          setMessage(t('musicPreferenceFailed'))
        }
      }

      // A hand-edited list can repeat a link or carry stray spaces; the Host reads it
      // trimmed and once, so the card shows the same rows, and a write from here
      // cleans both out of the configuration.
      const links = [...new Set((Array.isArray(draft.musicLinks) ? draft.musicLinks : [])
        .filter(entry => typeof entry === 'string')
        .map(entry => entry.trim())
        .filter(entry => entry !== ''))]
      const { rows, extras } = musicRows(library, links)
      // One line per source rather than one per song: a playlist is what a person added,
      // and the songs inside it are what they open when they want them.
      const groups = musicGroups(rows)
      // What the Host kept is the one selection there is; a playlist whose links are
      // gone is shown as All, the same fallback the Host made when it published.
      const playlistChoice = typeof library?.playlist === 'string'
        && groups.some(group => group.base === library.playlist) ? library.playlist : ''
      const selectedGroup = groups.find(group => group.base === playlistChoice)
      /** The volume on the Host, and a drag that has not been written yet. */
      const libraryVolume = typeof library?.volume === 'number' ? library.volume : MUSIC_VOLUME_DEFAULT
      const volumeValue = volumeDraft ?? libraryVolume
      React.useEffect(() => {
        setVolumeDraft((current) => current === undefined || current === libraryVolume ? undefined : current)
      }, [libraryVolume])
      /** Show a volume at once and write it once the drag settles. */
      const changeVolume = (value) => {
        setVolumeDraft(value)
        clearTimeout(volumeTimer.current)
        volumeTimer.current = setTimeout(() => { void savePreferences({ volume: value }) }, WRITE_DELAY_MS)
      }
      // The step-aside choices are this machine's own as well, so the card shows what
      // the Host answered and writes them through the same preferences route. A
      // slider still being dragged wins over that answer until its write lands.
      React.useEffect(() => {
        setDuckDraft((current) => {
          const shown = Object.entries(current).filter(([field, value]) => value !== library?.[field])
          return shown.length === Object.keys(current).length ? current : Object.fromEntries(shown)
        })
      }, [library])
      /** Show a step-aside slider at once and write it once the drag settles. */
      const changeDuck = (field, value) => {
        setDuckDraft((current) => ({ ...current, [field]: value }))
        clearTimeout(duckTimer.current)
        duckTimer.current = setTimeout(() => { void savePreferences({ [field]: value }) }, WRITE_DELAY_MS)
      }
      const duck = library?.duck === true
      const duckMode = library?.duckMode === 'pause' ? 'pause' : 'fade'
      const duckLevel = duckDraft.duckLevel
        ?? (typeof library?.duckLevel === 'number' ? library.duckLevel : MUSIC_DUCK_LEVEL_DEFAULT)
      const duckHoldSeconds = duckDraft.duckHoldSeconds
        ?? (typeof library?.duckHoldSeconds === 'number' ? library.duckHoldSeconds : MUSIC_DUCK_HOLD_DEFAULT)
      /** What the playlist picker offers: everything, then one row per playlist. */
      const playlistOptions = [
        h('option', { value: '', key: 'all' }, t('musicPlaylistAll', { count: groups.length })),
        ...groups.map(group => h('option', { value: group.base, key: group.base },
          t('musicPlaylistOption', { title: musicSetTitle(group), count: group.rows.length }))),
      ]
      const ready = rows.filter(row => row.state === 'ready').length
      // What the Host counted is authoritative once it answered — it also knows about
      // a file a person deleted by hand — and the rows are the fallback before that.
      const missing = library?.missing ?? rows.length - ready
      const sync = library?.sync ?? null
      const syncing = sync?.running === true
      const player = library?.player ?? null
      const playing = player?.playing === true
      const playingTitle = typeof player?.title === 'string' ? player.title : ''
      // A fade leaves the pet playing at a lower volume, so `playing` is still true
      // while `ducked` is: the step aside has to be named before the plain playing
      // state, or the card says the music is at the volume the slider holds while it
      // is turned down to a fifth of it.
      const nowText = playingTitle === ''
        ? t('musicNotPlaying')
        : player?.ducked === true
          ? t(player.duckedMode === 'pause' ? 'musicDucked' : 'musicDuckedFade', { title: playingTitle })
          : playing ? t('musicPlaying', { title: playingTitle })
            : t('musicPaused', { title: playingTitle })
      const warning = library?.warning === 'inside-checkout' ? t('musicWarnInsideCheckout')
        : library?.warning === 'unwritable' ? t('musicWarnUnwritable') : ''

      const ask = async (path) => {
        const response = await fetch(path, { method: 'POST' })
        return await response.json()
      }

      const addLink = async () => {
        const url = link.trim()
        if (url === '' || busy !== '') return
        if (links.includes(url)) { setMessage(t('musicAlready')); return }
        setBusy('add')
        setMessage(t('musicAdding'))
        // The list is config and the file is this machine's, so both are written here:
        // the list through the form (which is what the repository carries), the file
        // through the Host route that resolves and downloads it. One link can stand
        // for a whole set, so the Host is asked what it means first and only the links
        // the list does not already hold are added.
        const outcome = await expandMusicLink(ask, url)
        if (outcome?.ok !== true) {
          setMessage(musicReasonText(t, outcome ?? { reason: 'network' }))
          setBusy('')
          return
        }
        const fresh = Array.isArray(outcome.fresh) ? outcome.fresh : []
        if (fresh.length === 0) {
          setMessage(t('musicAlready'))
          setBusy('')
          return
        }
        write({ musicLinks: [...links, ...fresh] }, true)
        if (fresh.length === 1) {
          try {
            const result = await ask(`${MUSIC_DOWNLOAD_PATH}?url=${encodeURIComponent(fresh[0])}`)
            if (result.ok === true) {
              setMessage(t('musicAdded', { title: typeof result.title === 'string' && result.title !== '' ? result.title : fresh[0] }))
            } else {
              setMessage(musicReasonText(t, result))
            }
          } catch (error) {
            setMessage(musicReasonText(t, { reason: 'network', message: String(error?.message ?? error) }))
          }
        } else {
          // Added whole rather than fetched whole: the pet says how many, and the
          // fill-in button above is what starts the downloads.
          setMessage(t('musicSetAdded', { count: fresh.length }))
          try {
            await ask(`${MUSIC_ADDED_PATH}?count=${fresh.length}`)
          } catch (error) {
            console.warn('little-icon: the pet could not be told about the added songs', error)
          }
        }
        setLink('')
        setBusy('')
        await reload()
      }

      /** Drop one link, and the file it names on this machine. */
      const removeRow = async (row) => {
        write({ musicLinks: links.filter(entry => entry !== row.link) }, true)
        if (typeof row.id === 'string' && row.id !== '') {
          try {
            const result = await ask(`${MUSIC_REMOVE_PATH}?id=${encodeURIComponent(row.id)}`)
            if (result.ok !== true) setMessage(musicReasonText(t, result))
          } catch (error) {
            setMessage(musicReasonText(t, { reason: 'network', message: String(error?.message ?? error) }))
          }
        }
        await reload()
      }

      /** The one click that fills a machine in after it pulled the links. */
      const syncAll = async () => {
        setBusy('sync')
        try {
          const result = await ask(MUSIC_SYNC_PATH)
          if (result.ok !== true) setMessage(result.reason === 'running' ? t('musicSyncRunning') : musicReasonText(t, result))
          else if (result.started === 0) setMessage(t('musicSyncNone'))
        } catch (error) {
          setMessage(musicReasonText(t, { reason: 'network', message: String(error?.message ?? error) }))
        }
        setBusy('')
        await reload()
      }

      /** Delete one file that no link claims; the Host may refuse it while the pet plays it. */
      const removeFile = async (row) => {
        try {
          const result = await ask(`${MUSIC_REMOVE_PATH}?id=${encodeURIComponent(row.id)}`)
          if (result.ok !== true) setMessage(musicReasonText(t, result))
        } catch (error) {
          setMessage(musicReasonText(t, { reason: 'network', message: String(error?.message ?? error) }))
        }
        await reload()
      }

      /** One playback command for the pet, which is the half that owns the audio. */
      const command = async (action) => {
        try { await ask(`${MUSIC_COMMAND_PATH}?action=${action}`) } catch { /* the next read shows the truth */ }
        await reload()
      }

      const stateText = (state) => state === 'ready' ? t('musicReady')
        : state === 'downloading' ? t('musicDownloading')
          : state === 'failed' ? t('musicFailed')
            : state === 'missing' ? t('musicMissing') : ''

      const musicDirControl = h('div', { className: 'dli-path' },
        h('input', {
          className: 'dli-text', type: 'text', disabled: !editable,
          value: draft.musicDir ?? '', placeholder: t('musicDirPlaceholder'),
          onChange: (event) => props.echo({ musicDir: event.target.value }),
          onBlur: (event) => write({ musicDir: event.target.value.trim() }, true),
          onKeyDown: (event) => { if (event.key === 'Enter') event.target.blur() },
        }),
        h('button', {
          className: 'dli-button', type: 'button', disabled: !editable,
          onClick: () => {
            void pickDirectory().then((picked) => {
              if (typeof picked === 'string' && picked !== '') write({ musicDir: picked }, true)
            })
          },
        }, t('shotDirBrowse')))

      const rowOf = (row, extra, child = false) => h('div', {
        className: child ? 'dli-music-row dli-music-row-child' : 'dli-music-row',
        key: `${extra ? 'extra' : 'link'}-${row.id || row.link}`,
      },
        h('span', { className: 'dli-music-name', title: row.link }, row.title !== '' ? row.title : row.link),
        h('span', { className: 'dli-music-state', 'data-state': row.state }, stateText(row.state)),
        h('button', {
          className: 'dli-button', type: 'button', disabled: !editable,
          title: t('musicRemoveHint'),
          onClick: () => { void (extra ? removeFile(row) : removeRow(row)) },
        }, extra ? t('musicExtrasRemove') : t('musicRemove')))

      /** Drop every link of one set, and this machine's files for the rows that have one. */
      const removeSet = async (group) => {
        const setLinks = group.rows.map(row => row.link)
        write({ musicLinks: links.filter(entry => !setLinks.includes(entry)) }, true)
        const ids = group.rows.map(row => row.id).filter(id => typeof id === 'string' && id !== '')
        if (ids.length === 0) return
        try {
          const result = await ask(`${MUSIC_REMOVE_PATH}?ids=${encodeURIComponent(ids.join(','))}`)
          if (result.ok !== true) setMessage(musicReasonText(t, result))
          // One file the Host refused to delete — the one the pet is playing — leaves the
          // rest of the set gone, so the line says what stayed rather than looking clean.
          else if (result.failed > 0) setMessage(t('musicSetRemovePartial', { count: result.failed }))
        } catch (error) {
          setMessage(musicReasonText(t, { reason: 'network', message: String(error?.message ?? error) }))
        }
        await reload()
      }

      /**
       * One set as a line of its own: what it is, how much of it is here, and the two
       * things a set needs — opening, and going away in one step rather than a hundred.
       */
      const setRowOf = (group) => {
        const open = openSets[group.base] === true
        const ready = group.rows.filter(row => row.state === 'ready').length
        return h('div', { className: 'dli-music-set', key: `set-${group.base}` },
          h('div', { className: 'dli-music-row' },
            h('span', { className: 'dli-music-name', title: group.base }, musicSetTitle(group)),
            h('span', { className: 'dli-music-state' }, t('musicSetCount', { count: group.rows.length, ready })),
            h('span', { className: 'dli-music-set-buttons' },
              h('button', {
                className: 'dli-button', type: 'button',
                onClick: () => setOpenSets({ ...openSets, [group.base]: !open }),
              }, open ? t('musicSetClose') : t('musicSetOpen')),
              h('button', {
                className: 'dli-button', type: 'button', disabled: !editable,
                onClick: () => { void removeSet(group) },
              }, ready > 0 ? t('musicSetRemoveFiles', { count: ready }) : t('musicSetRemove')))),
          open ? group.rows.map(row => rowOf(row, false, true)) : null)
      }

      const list = h('div', { className: 'dli-music' },
        h('div', { className: 'dli-music-now' },
          h('span', { className: 'dli-music-title' }, nowText),
          h('button', { className: 'dli-button', type: 'button', disabled: !editable, onClick: () => { void command('play') } }, t('musicPlay')),
          h('button', { className: 'dli-button', type: 'button', disabled: !editable, onClick: () => { void command('pause') } }, t('musicPause')),
          h('button', { className: 'dli-button', type: 'button', disabled: !editable, onClick: () => { void command('prev') } }, t('musicPrev')),
          h('button', { className: 'dli-button', type: 'button', disabled: !editable, onClick: () => { void command('next') } }, t('musicNext'))),
        h('div', { className: 'dli-music-add' },
          h('input', {
            className: 'dli-text', type: 'text', disabled: !editable || busy !== '',
            value: link, placeholder: t('musicAddPlaceholder'),
            onChange: (event) => setLink(event.target.value),
            onKeyDown: (event) => { if (event.key === 'Enter') void addLink() },
          }),
          h('button', {
            className: 'dli-button', type: 'button',
            disabled: !editable || busy !== '' || syncing || link.trim() === '',
            onClick: () => { void addLink() },
          }, busy === 'add' ? t('musicAdding') : t('musicAdd'))),
        // Which playlist the pet plays, and whether it draws from it at random. A
        // selection whose links are gone falls back to everything rather than leaving
        // the pet with nothing, and the Host does the same on its side.
        h(Row, {
          label: t('musicPlaylist'),
          value: playlistChoice === '' ? t('musicPlaylistAllValue') : musicSetTitle(selectedGroup ?? { base: playlistChoice, title: '', rows: [] }),
          text: t('musicPlaylistHint'), disabled: !editable,
          control: h('select', {
            className: 'dli-select', disabled: !editable, value: playlistChoice,
            onChange: (event) => { void savePreferences({ playlist: event.target.value }) },
          }, playlistOptions),
        }),
        h(Row, {
          label: t('musicShuffle'), text: t('musicShuffleHint'), inline: true, disabled: !editable,
          control: h('input', {
            type: 'checkbox', disabled: !editable, checked: library?.shuffle === true,
            onChange: (event) => { void savePreferences({ shuffle: event.target.checked }) },
          }),
        }),
        // Not playing over somebody else's video is the pet's own decision, made
        // where the audio is: these choices are what it obeys. A fade is the default
        // because it reads as a gesture rather than as an interruption, and the
        // level only means anything while the fade is the one in force.
        h(Row, {
          label: t('musicDuck'), text: t('musicDuckHint'), inline: true, disabled: !editable,
          control: h('input', {
            type: 'checkbox', disabled: !editable, checked: duck,
            onChange: (event) => { void savePreferences({ duck: event.target.checked }) },
          }),
        }),
        h(Row, {
          label: t('musicDuckMode'), text: t('musicDuckModeHint'),
          disabled: !editable || !duck,
          control: h('select', {
            className: 'dli-select',
            disabled: !editable || !duck,
            value: duckMode,
            onChange: (event) => { void savePreferences({ duckMode: event.target.value }) },
          },
          h('option', { value: 'fade' }, t('musicDuckFade')),
          h('option', { value: 'pause' }, t('musicDuckPause'))),
        }),
        duck && duckMode === 'pause' ? null : h(Row, {
          label: t('musicDuckLevel'),
          value: t('percent', { value: Math.round(duckLevel) }),
          text: t('musicDuckLevelHint'), disabled: !editable || !duck,
          control: h('input', {
            min: MUSIC_DUCK_LEVEL.min, max: MUSIC_DUCK_LEVEL.max, step: MUSIC_DUCK_LEVEL.step,
            className: 'dli-slider', type: 'range', value: duckLevel,
            disabled: !editable || !duck,
            onChange: (event) => { changeDuck('duckLevel', Number(event.target.value)) },
          }),
        }),
        h(Row, {
          label: t('musicDuckHold'),
          value: t('seconds', { value: Math.round(duckHoldSeconds) }),
          text: t('musicDuckHoldHint'), disabled: !editable || !duck,
          control: h('input', {
            min: MUSIC_DUCK_HOLD.min, max: MUSIC_DUCK_HOLD.max, step: MUSIC_DUCK_HOLD.step,
            className: 'dli-slider', type: 'range', value: duckHoldSeconds,
            disabled: !editable || !duck,
            onChange: (event) => { changeDuck('duckHoldSeconds', Number(event.target.value)) },
          }),
        }),
        rows.length === 0 ? h('div', { className: 'dli-hint' }, t('musicListEmpty'))
          : groups.map((group) => (group.rows.length === 1 ? rowOf(group.rows[0], false) : setRowOf(group))),
        h('div', { className: 'dli-music-foot' },
          h('button', {
            className: 'dli-button', type: 'button',
            disabled: !editable || syncing || busy === 'sync' || missing === 0,
            onClick: () => { void syncAll() },
          }, syncing
            ? t('musicSyncing', { done: sync?.done ?? 0, total: sync?.total ?? 0 })
            : missing > 0 ? t('musicSync', { count: missing }) : t('musicSyncNone')),
          h('span', { className: 'dli-hint' }, t('musicCount', { count: ready }))),
        extras.length === 0 ? null : h('div', { className: 'dli-music-extras' },
          h('div', { className: 'dli-hint' }, t('musicExtras')),
          extras.map(row => rowOf(row, true))),
        message === '' ? null : h('div', { className: 'dli-hint dli-music-message' }, message),
        libraryError === '' ? null : h('div', { className: 'dli-music-warning' }, t('musicReadFailed', { message: libraryError })),
        warning === '' ? null : h('div', { className: 'dli-music-warning' }, warning))

      return h('div', null,
        h(Row, {
          label: t('musicVolume'), value: t('percent', { value: Math.round(volumeValue) }),
          text: t('musicVolumeHint'), disabled: !editable,
          control: h('input', {
            className: 'dli-slider', type: 'range', disabled: !editable, value: volumeValue,
            min: MUSIC_VOLUME.min, max: MUSIC_VOLUME.max, step: MUSIC_VOLUME.step,
            onChange: (event) => changeVolume(Number(event.target.value)),
          }),
        }),
        h(Row, {
          label: t('musicDir'), text: t('musicDirHint'), disabled: !editable,
          control: musicDirControl,
        }),
        h(Row, {
          label: t('musicList'), disabled: !editable,
          control: list,
        }))
    }

    /**
     * The host name one card shows under its title.
     * @param url - the entry's address.
     * @returns the host, or the address itself when no part of it parses.
     */
    function favoritesHost(url) {
      try {
        return new URL(url).hostname
      } catch {
        return url
      }
    }

    /** The eight tile colours a card with no icon cycles through, by its id. */
    const FAVORITES_HUES = [210, 265, 160, 20, 330, 90, 190, 45]

    /**
     * The tile colour of one entry, derived from its id so a card keeps its colour.
     * @param id - the entry's id.
     * @returns a hue in degrees.
     */
    function favoritesHue(id) {
      let hash = 0
      for (const character of String(id)) hash = (hash * 31 + character.codePointAt(0)) % 100000
      return FAVORITES_HUES[hash % FAVORITES_HUES.length]
    }

    /**
     * The letter a card with no icon shows: the title's first character, or the
     * host's when the title is blank.
     * @param entry - one entry.
     * @returns one character.
     */
    function favoritesInitial(entry) {
      const title = String(entry.title ?? '').trim()
      const source = title !== '' ? title : favoritesHost(entry.url).replace(/^www\./u, '')
      return [...source][0] ?? '?'
    }

    /**
     * The library, edited in the plugin's own Sidebar page.
     *
     * The Browser tab cannot host this: the Desktop's guest partition refuses every
     * request to this Host, so an embedded page could neither read the library nor
     * save it. A page of this plugin's own is rendered in the application window,
     * which is what makes its fetch same-origin and authenticated.
     * @param props - slot props plus the inject face: `load` reads the library and
     *   `save` posts the whole list back with the revision it was generated from.
     * @returns the panel.
     */
    function FavoritesPanel(props) {
      const { t } = props
      const { tab } = props.useTabInfo()
      const [phase, setPhase] = React.useState('loading')
      const [data, setData] = React.useState(undefined)
      const [failure, setFailure] = React.useState('')
      const [attempt, setAttempt] = React.useState(0)
      const [query, setQuery] = React.useState('')
      const [group, setGroup] = React.useState('')
      const [collapsed, setCollapsed] = React.useState({})
      const [draft, setDraft] = React.useState(undefined)
      const [saving, setSaving] = React.useState(false)

      React.useEffect(() => {
        const controller = new AbortController()
        setPhase('loading')
        props.load(controller.signal).then(
          (result) => {
            if (controller.signal.aborted) return
            if (result.ok !== true) {
              setFailure(result.message ?? result.reason ?? 'failed')
              setPhase('failed')
              return
            }
            setData(result)
            setFailure('')
            setPhase('settled')
          },
          (error) => {
            if (controller.signal.aborted) return
            setFailure(error instanceof Error ? error.message : String(error))
            setPhase('failed')
          },
        )
        return () => controller.abort()
      }, [attempt, tab.navigation.revision])

      const bookmarks = data !== undefined && Array.isArray(data.bookmarks) ? data.bookmarks : []

      const groups = React.useMemo(() => {
        const order = []
        const byName = new Map()
        for (const entry of bookmarks) {
          const name = typeof entry.group === 'string' ? entry.group : ''
          if (!byName.has(name)) {
            byName.set(name, [])
            order.push(name)
          }
          byName.get(name).push(entry)
        }
        // "常用" leads the list the way it leads the generated page: it is the set a
        // person reaches for, not a group that follows whichever entry names it first.
        const leading = LEADING_FAVORITE_GROUPS.filter(name => byName.has(name))
        return { order: [...leading, ...order.filter(name => !leading.includes(name))], byName }
      }, [bookmarks])

      const needle = query.trim().toLowerCase()
      const matches = (entry) => {
        if (group !== '' && (entry.group ?? '') !== group) return false
        if (needle === '') return true
        const tags = Array.isArray(entry.autoTags) ? entry.autoTags : []
        return [entry.title, entry.url, entry.group, entry.notes, ...tags]
          .join(' ').toLowerCase().includes(needle)
      }

      /**
       * Post one list back and reload it.
       * @param next - the whole list, as the panel would show it.
       * @returns whether the Host accepted it.
       */
      const commit = async (next) => {
        if (data === undefined) return false
        setSaving(true)
        setFailure('')
        try {
          const answer = await props.save(
            data.revision,
            next.map((entry) => ({
              id: entry.id ?? '',
              url: entry.url,
              title: entry.title ?? '',
              group: entry.group ?? '',
              notes: entry.notes ?? '',
              autoTags: Array.isArray(entry.autoTags) ? entry.autoTags : [],
              pinned: entry.pinned === true,
            })),
          )
          if (answer.ok !== true) {
            setFailure(answer.reason === 'stale' ? t('favoritesStale') : (answer.message ?? 'failed'))
            return false
          }
          setAttempt((value) => value + 1)
          return true
        } catch (error) {
          setFailure(error instanceof Error ? error.message : String(error))
          return false
        } finally {
          setSaving(false)
        }
      }

      /**
       * Open the form on one entry, or on a new one.
       * @param entry - the entry to edit, or undefined to add.
       */
      const openEditor = (entry) => {
        setFailure('')
        setDraft({
          id: entry === undefined ? '' : entry.id,
          url: entry === undefined ? '' : entry.url,
          title: entry === undefined ? '' : (entry.title ?? ''),
          // A new entry files under the folder the filter is showing, which is what
          // makes "add one here" mean the place the person is looking at.
          group: entry === undefined ? group : (entry.group ?? ''),
          tags: entry === undefined ? '' : (Array.isArray(entry.autoTags) ? entry.autoTags.join(' ') : ''),
          notes: entry === undefined ? '' : (entry.notes ?? ''),
          pinned: entry === undefined ? false : entry.pinned === true,
        })
      }

      const field = (name, patch) => setDraft((current) => ({ ...current, [name]: patch }))

      const submit = async (event) => {
        event.preventDefault()
        if (draft === undefined) return
        const url = draft.url.trim()
        if (url === '') {
          setFailure(t('favoritesNeedUrl'))
          return
        }
        const raw = {
          url,
          title: draft.title.trim(),
          group: draft.group.trim(),
          notes: draft.notes,
          autoTags: draft.tags.split(/[,，、;；\s]+/u).filter((tag) => tag !== ''),
          pinned: draft.pinned,
        }
        const next = draft.id === ''
          ? [...bookmarks, raw]
          : bookmarks.map((entry) => (entry.id === draft.id ? { ...entry, ...raw } : entry))
        if (await commit(next)) setDraft(undefined)
      }

      const remove = async (entry) => {
        if (!window.confirm(t('favoritesDeleteConfirm', { title: entry.title || entry.url }))) return
        await commit(bookmarks.filter((item) => item.id !== entry.id))
      }

      const card = (entry) => {
        const tags = Array.isArray(entry.autoTags) ? entry.autoTags : []
        const marks = []
        if (entry.pinned === true) marks.push(h('span', { key: 'pin', className: 'dli-fav-mark', 'data-pin': 'true' }, t('favoritesPinned')))
        for (const tag of tags) marks.push(h('span', { key: `tag-${tag}`, className: 'dli-fav-mark' }, tag))
        return h('li', { key: entry.id, className: 'dli-fav-card' },
          h('a', {
            className: 'dli-fav-hit', href: entry.url, target: '_blank', rel: 'noopener noreferrer', title: entry.url,
          },
          entry.icon
            ? h('img', { className: 'dli-fav-icon', src: entry.icon, alt: '' })
            : h('span', {
              className: 'dli-fav-tile',
              style: { background: `hsl(${favoritesHue(entry.id)} 45% 46%)` },
              'aria-hidden': 'true',
            }, favoritesInitial(entry)),
          h('span', { className: 'dli-fav-text' },
            h('span', { className: 'dli-fav-name' }, (entry.title ?? '') !== '' ? entry.title : favoritesHost(entry.url)),
            h('span', { className: 'dli-fav-host' }, favoritesHost(entry.url)))),
          h('div', { className: 'dli-fav-tools' },
            h('button', {
              type: 'button', className: 'dli-fav-tool', title: t('favoritesEdit'),
              onClick: () => openEditor(entry),
            }, '✎'),
            h('button', {
              type: 'button', className: 'dli-fav-tool', title: t('favoritesDelete'),
              disabled: saving,
              onClick: () => { void remove(entry) },
            }, '✕')),
          marks.length === 0 ? null : h('div', { className: 'dli-fav-marks' }, marks))
      }

      const section = (item) => {
        const key = item.key ?? (item.name === '' ? '\u0000ungrouped' : item.name)
        const folded = collapsed[key] === true
        return h('section', { key, className: 'dli-fav-group' },
          h('h3', {
            onClick: () => setCollapsed((current) => ({ ...current, [key]: !folded })),
            'aria-expanded': folded ? 'false' : 'true',
          }, h('span', { className: 'dli-fav-fold' }, folded ? '▸' : '▾'),
            h('span', null, item.name === '' ? t('favoritesUngrouped') : item.name),
            h('span', { className: 'dli-fav-tally' }, String(item.entries.length))),
          folded ? null : h('ul', { className: 'dli-fav-cards' }, item.entries.map(card)))
      }

      // A folder may legitimately be named 置顶, so the pinned section carries a key
      // of its own rather than borrowing the name it shows.
      const pinned = bookmarks.filter((entry) => entry.pinned === true && matches(entry))
      const sections = []
      if (pinned.length > 0) sections.push({ key: '\u0000pinned', name: t('favoritesPinned'), entries: pinned })
      for (const name of groups.order) {
        const entries = groups.byName.get(name).filter(matches)
        if (entries.length > 0) sections.push({ name, entries })
      }
      const shown = sections.reduce((total, item) => total + item.entries.length, 0)
      // One key per chip: a folder named 未分组 is not the "all" chip, and the two
      // would otherwise both be described by an empty name.
      const chips = [{ key: '\u0000all', name: '', label: t('favoritesAll') }]
        .concat(groups.order.map((name) => ({
          key: name === '' ? '\u0000ungrouped' : name,
          name,
          label: name === '' ? t('favoritesUngrouped') : name,
        })))

      const form = draft === undefined ? null : h('form', { className: 'dli-fav-form', onSubmit: (event) => { void submit(event) } },
        h('h3', null, draft.id === '' ? t('favoritesFormAdd') : t('favoritesFormEdit')),
        h('label', null, t('favoritesUrl'),
          h('input', {
            type: 'url', className: 'dli-text', required: true, value: draft.url,
            placeholder: t('favoritesUrlPlaceholder'),
            onChange: (event) => field('url', event.target.value),
          })),
        h('label', null, t('favoritesTitle'),
          h('input', {
            type: 'text', className: 'dli-text', value: draft.title,
            placeholder: t('favoritesTitlePlaceholder'),
            onChange: (event) => field('title', event.target.value),
          })),
        h('label', null, t('favoritesGroup'),
          h('input', {
            type: 'text', className: 'dli-text', value: draft.group, list: 'dli-fav-groups',
            placeholder: t('favoritesGroupPlaceholder'),
            onChange: (event) => field('group', event.target.value),
          })),
        h('datalist', { id: 'dli-fav-groups' },
          groups.order.filter((name) => name !== '')
            .map((name) => h('option', { key: name, value: name }))),
        h('label', null, t('favoritesTags'),
          h('input', {
            type: 'text', className: 'dli-text', value: draft.tags,
            placeholder: t('favoritesTagsPlaceholder'),
            onChange: (event) => field('tags', event.target.value),
          })),
        h('label', null, t('favoritesNotes'),
          h('textarea', {
            className: 'dli-text', rows: 3, value: draft.notes,
            placeholder: t('favoritesNotesPlaceholder'),
            onChange: (event) => field('notes', event.target.value),
          })),
        h('label', { className: 'dli-fav-check' },
          h('input', {
            type: 'checkbox', checked: draft.pinned === true,
            onChange: (event) => field('pinned', event.target.checked),
          }),
          t('favoritesPin')),
        failure === '' ? null : h('p', { className: 'dli-fav-error', role: 'alert' }, failure),
        h('div', { className: 'dli-fav-actions' },
          h('button', {
            type: 'button', className: 'dli-button', disabled: saving,
            onClick: () => { setDraft(undefined); setFailure('') },
          }, t('favoritesCancel')),
          h('button', {
            type: 'submit', className: 'dli-button', disabled: saving,
          }, saving ? t('favoritesSaving') : t('favoritesSave'))))

      if (phase === 'loading' && data === undefined) {
        return h('div', { className: 'dli-fav' }, h('p', { className: 'dli-hint' }, t('gitLoading')))
      }
      if (phase === 'failed') {
        return h('div', { className: 'dli-fav' },
          h('p', { className: 'dli-fav-error', role: 'alert' }, t('favoritesLoadFailed', { message: failure })),
          h('div', null, h('button', {
            type: 'button', className: 'dli-button', onClick: () => setAttempt((value) => value + 1),
          }, t('favoritesReload'))))
      }

      return h('div', { className: 'dli-fav' },
        h('div', { className: 'dli-fav-bar' },
          h('input', {
            type: 'search', className: 'dli-text', value: query,
            placeholder: t('favoritesSearch'), 'aria-label': t('favoritesSearch'),
            onChange: (event) => setQuery(event.target.value),
          }),
          h('span', { className: 'dli-fav-count' }, t('favoritesCount', { shown, total: bookmarks.length })),
          // The library is also edited outside this page — a `git pull` on another
          // machine, or a hand edit — so the read is repeatable on demand.
          h('button', {
            type: 'button', className: 'dli-button', disabled: saving,
            onClick: () => setAttempt((value) => value + 1),
          }, t('favoritesReload')),
          h('button', {
            type: 'button', className: 'dli-button', disabled: saving,
            onClick: () => openEditor(undefined),
          }, t('favoritesAdd'))),
        h('div', { className: 'dli-fav-chips' }, chips.map((chip) => h('button', {
          key: chip.key,
          type: 'button',
          className: 'dli-fav-chip',
          'data-on': chip.name === group ? 'true' : 'false',
          onClick: () => setGroup(chip.name),
        }, chip.label))),
        form,
        failure !== '' && draft === undefined
          ? h('p', { className: 'dli-fav-error', role: 'alert' }, failure)
          : null,
        h('div', { className: 'dli-fav-list' },
          sections.length === 0
            ? h('p', { className: 'dli-hint' }, bookmarks.length === 0 ? t('favoritesEmpty') : t('favoritesNoMatch'))
            : sections.map((item) => section(item))))
    }

    /**
     * The pet's settings card.
     * @param props - slot props from `plugins.bundle.config` plus the inject face:
     *   the `usePetSettings` hook over the mirrored form and the `write` callback.
     * @returns the summary line, or the settings card.
     */
    function PetSettings(props) {
      const { t, view } = props
      if (view === 'summary') return h('span', null, t('summary'))

      const live = props.usePetSettings((snapshot) => snapshot)
      const accepted = { ...DEFAULTS, ...(live.value ?? {}) }
      // Sliders follow the pointer locally; the plugin merges their writes once
      // the drag settles, so the card stays responsive without one profile write
      // per pixel.
      const [draft, setDraft] = React.useState(accepted)
      React.useEffect(() => { setDraft(accepted) }, [live.value])

      const write = (patch, immediate) => {
        setDraft((current) => ({ ...current, ...patch }))
        props.write(patch, immediate)
      }

      /** Ask for a folder and store it; a cancelled picker changes nothing. */
      const pickDirectoryIntoFolder = async () => {
        const picked = await props.pickDirectory()
        if (typeof picked === 'string' && picked !== '') write({ shotDir: picked }, true)
      }

      const editable = live.status === 'ready' && live.writable === true
      /** Slider props: local echo while dragging, one write after it settles. */
      const slider = (field) => ({
        className: 'dli-slider', type: 'range', disabled: !editable, value: draft[field],
        onChange: (event) => write({ [field]: Number(event.target.value) }, false),
      })
      /** Switch props: one write per click. */
      const toggle = (field) => ({
        type: 'checkbox', disabled: !editable, checked: draft[field] === true,
        onChange: (event) => write({ [field]: event.target.checked }, true),
      })
      /**
       * The folder control: a path box that writes when it is left — typing is a
       * local echo, not one profile write per keystroke — beside the button that
       * fills it from the directory picker.
       */
      const shotDirControl = h('div', { className: 'dli-path' },
        h('input', {
          className: 'dli-text', type: 'text', disabled: !editable,
          value: draft.shotDir ?? '', placeholder: t('shotDirPlaceholder'),
          onChange: (event) => setDraft((current) => ({ ...current, shotDir: event.target.value })),
          onBlur: (event) => write({ shotDir: event.target.value.trim() }, true),
          onKeyDown: (event) => { if (event.key === 'Enter') event.target.blur() },
        }),
        h('button', {
          className: 'dli-button', type: 'button', disabled: !editable,
          onClick: () => { void pickDirectoryIntoFolder() },
        }, t('shotDirBrowse')))

      /** Local echo for one form field, for a box that writes on leaving rather than per keystroke. */
      const echo = (patch) => setDraft((current) => ({ ...current, ...patch }))

      /** The clip folder, the same control the capture folder uses, over its own field. */
      const videoClipDirControl = h('div', { className: 'dli-path' },
        h('input', {
          className: 'dli-text', type: 'text', disabled: !editable,
          value: draft.videoClipDir ?? '', placeholder: t('videoClipDirPlaceholder'),
          onChange: (event) => setDraft((current) => ({ ...current, videoClipDir: event.target.value })),
          onBlur: (event) => write({ videoClipDir: event.target.value.trim() }, true),
          onKeyDown: (event) => { if (event.key === 'Enter') event.target.blur() },
        }),
        h('button', {
          className: 'dli-button', type: 'button', disabled: !editable,
          onClick: () => {
            void props.pickDirectory().then((picked) => {
              if (typeof picked === 'string' && picked !== '') write({ videoClipDir: picked }, true)
            })
          },
        }, t('shotDirBrowse')))

      /** The recording folder, the same control again over the field the pet reads. */
      const recordDirControl = h('div', { className: 'dli-path' },
        h('input', {
          className: 'dli-text', type: 'text', disabled: !editable,
          value: draft.recordDir ?? '', placeholder: t('recordDirPlaceholder'),
          onChange: (event) => setDraft((current) => ({ ...current, recordDir: event.target.value })),
          onBlur: (event) => write({ recordDir: event.target.value.trim() }, true),
          onKeyDown: (event) => { if (event.key === 'Enter') event.target.blur() },
        }),
        h('button', {
          className: 'dli-button', type: 'button', disabled: !editable,
          onClick: () => {
            void props.pickDirectory().then((picked) => {
              if (typeof picked === 'string' && picked !== '') write({ recordDir: picked }, true)
            })
          },
        }, t('shotDirBrowse')))

      const musicSection = h(MusicSection, {
        t, editable, draft, write, slider, pickDirectory: props.pickDirectory, echo,
      })

      return h('div', { className: 'dli-page' },
        Section({ title: t('groupPet') }),
        h(Row, {
          label: t('enable'), text: t('enableHint'), inline: true, disabled: !editable,
          control: h('input', toggle('enabled')),
        }),
        Section({ title: t('groupMusic'), hint: t('musicHint') }),
        musicSection,
        Section({ title: t('groupLook') }),
        h(Row, {
          label: t('size'), value: t('pixels', { value: draft.size }), text: t('sizeHint'), disabled: !editable,
          control: h('input', { min: SIZE.min, max: SIZE.max, step: SIZE.step, ...slider('size') }),
        }),
        h(Row, {
          label: t('translucent'), text: t('translucentHint'), inline: true, disabled: !editable,
          control: h('input', toggle('translucent')),
        }),
        h(Row, {
          label: t('opacity'), value: t('percent', { value: Math.round(draft.idleOpacity * 100) }),
          text: t('opacityHint'), disabled: !editable || draft.translucent !== true,
          control: h('input', {
            min: OPACITY.min, max: OPACITY.max, step: OPACITY.step,
            ...slider('idleOpacity'),
            disabled: !editable || draft.translucent !== true,
          }),
        }),
        h(Row, {
          label: t('topmost'), text: t('topmostHint'), inline: true, disabled: !editable,
          control: h('input', toggle('topmost')),
        }),
        Section({ title: t('groupBehavior') }),
        h(Row, {
          label: t('click'), text: t('clickHint'), disabled: !editable,
          control: h('select', {
            className: 'dli-select', value: draft.clickAction, disabled: !editable,
            onChange: (event) => write({ clickAction: event.target.value }, true),
          },
          h('option', { value: 'toggle' }, t('clickToggle')),
          h('option', { value: 'minimize' }, t('clickMinimize')),
          h('option', { value: 'none' }, t('clickNone'))),
        }),
        h(Row, {
          label: t('autoHide'), text: t('autoHideHint'), inline: true, disabled: !editable,
          control: h('input', toggle('autoHide')),
        }),
        h(Row, {
          label: t('autoHideSeconds'), value: t('seconds', { value: draft.autoHideSeconds }),
          disabled: !editable || draft.autoHide !== true,
          control: h('input', {
            min: AUTO_HIDE_SECONDS.min, max: AUTO_HIDE_SECONDS.max, step: AUTO_HIDE_SECONDS.step,
            ...slider('autoHideSeconds'),
            disabled: !editable || draft.autoHide !== true,
          }),
        }),
        h(Row, {
          label: t('alertNotice'), text: t('alertNoticeHint'), inline: true, disabled: !editable,
          control: h('input', toggle('alertNotice')),
        }),
        h(Row, {
          label: t('pageMenu'), text: t('pageMenuHint'), inline: true, disabled: !editable,
          control: h('input', toggle('pageMenu')),
        }),
        h(Row, {
          label: t('pace'), value: t('milliseconds', { value: draft.frameMs }), text: t('paceHint'), disabled: !editable,
          control: h('input', { min: FRAME_MS.min, max: FRAME_MS.max, step: FRAME_MS.step, ...slider('frameMs') }),
        }),
        Section({ title: t('groupShot') }),
        h(Row, {
          label: t('shotDir'), text: t('shotDirHint'), disabled: !editable,
          control: shotDirControl,
        }),
        h(Row, {
          label: t('videoClipDir'), text: t('videoClipDirHint'), disabled: !editable,
          control: videoClipDirControl,
        }),
        h(Row, {
          label: t('recordDir'), text: t('recordDirHint'), disabled: !editable,
          control: recordDirControl,
        }),
        h('details', { className: 'dli-details' },
          h('summary', null, t('advanced')),
          h('div', { className: 'dli-grid' },
            h(Row, {
              label: t('happyMs'), value: t('milliseconds', { value: draft.happyMs }),
              text: t('happyHint'), disabled: !editable,
              control: h('input', { min: HOLD_MS.min, max: HOLD_MS.max, step: HOLD_MS.step, ...slider('happyMs') }),
            }),
            h(Row, {
              label: t('boredEvery'), value: t('seconds', { value: draft.boredEverySeconds }),
              text: t('boredHint'), disabled: !editable,
              control: h('input', {
                min: BORED_EVERY_SECONDS.min, max: BORED_EVERY_SECONDS.max, step: BORED_EVERY_SECONDS.step,
                ...slider('boredEverySeconds'),
              }),
            }),
            h(Row, {
              label: t('boredMs'), value: t('milliseconds', { value: draft.boredMs }), disabled: !editable,
              control: h('input', { min: BORED_MS.min, max: BORED_MS.max, step: BORED_MS.step, ...slider('boredMs') }),
            }),
            h(Row, {
              label: t('sleepAfter'), value: t('seconds', { value: draft.sleepAfterSeconds }),
              text: t('sleepHint'), disabled: !editable,
              control: h('input', {
                min: SLEEP_SECONDS.min, max: SLEEP_SECONDS.max, step: SLEEP_SECONDS.step,
                ...slider('sleepAfterSeconds'),
              }),
            }),
            h(Row, {
              label: t('hiddenSleep'), value: t('seconds', { value: draft.sleepWhenHiddenSeconds }),
              text: t('hiddenSleepHint'), disabled: !editable,
              control: h('input', {
                min: HIDDEN_SECONDS.min, max: HIDDEN_SECONDS.max, step: HIDDEN_SECONDS.step,
                ...slider('sleepWhenHiddenSeconds'),
              }),
            }),
            h(Row, {
              label: t('pollMs'), value: t('milliseconds', { value: draft.pollMs }), text: t('pollMsHint'), disabled: !editable,
              control: h('input', { min: POLL_MS.min, max: POLL_MS.max, step: POLL_MS.step, ...slider('pollMs') }),
            }))),
        h('div', { className: 'dli-status' },
          editable
            ? (live.save === 'saved' ? t('saved') : live.save === 'failed' ? t('failed') : '')
            : t('unavailable')))
    }

    // ---- git page -----------------------------------------------------------

    /** Porcelain letters as copy keys; the untracked pair is not one of them. */
    const CHANGE_COPY = {
      M: 'gitModified',
      A: 'gitAdded',
      D: 'gitDeleted',
      R: 'gitRenamed',
      C: 'gitCopied',
      U: 'gitConflicted',
      T: 'gitTypeChanged',
    }

    /** The same letters as badge colors. */
    const CHANGE_TONE = { M: 'modified', A: 'new', D: 'deleted', R: 'moved', C: 'moved', U: 'conflict' }

    /**
     * Read one `git status --porcelain` pair as what a row shows.
     * @param t - namespace-bound translate.
     * @param status - the two letters Git reported.
     * @returns the label, the badge color, and whether the change is staged.
     */
    function describeChange(t, status) {
      // `??` is not two statuses but one statement about the path: Git has never
      // been told about it, which is what "new file" means in this list.
      if (status === '??') return { label: t('gitUntracked'), tone: 'new', staged: false }
      const staged = status[0] !== ' ' && status[0] !== '?'
      const letter = staged ? status[0] : status[1]
      const copy = CHANGE_COPY[letter]
      return {
        label: copy === undefined ? t('gitUnknown') : t(copy),
        tone: CHANGE_TONE[letter] ?? 'other',
        staged,
      }
    }

    /**
     * Read one commit file's status as what a row shows.
     *
     * Unlike the listing's two porcelain letters this is one letter, and a rename
     * or copy carries its similarity score in the same field (`R100`), which the
     * badge drops: the row already shows the two paths.
     * @param t - namespace-bound translate.
     * @param status - the status `git diff-tree --name-status` reported.
     * @returns the label and the badge color.
     */
    function describeCommitFile(t, status) {
      const letter = status[0]
      const copy = CHANGE_COPY[letter]
      return {
        label: copy === undefined ? t('gitUnknown') : t(copy),
        tone: CHANGE_TONE[letter] ?? 'other',
      }
    }

    /**
     * Why a read produced no repository, in words.
     * @param t - namespace-bound translate.
     * @param result - the Host's refusal.
     * @returns the line to show in place of the two columns.
     */
    function gitReason(t, result) {
      switch (result.reason) {
        case 'no-cwd': return t('gitNoCwd')
        case 'no-dir': return t('gitNoDir')
        case 'no-git': return t('gitNoGit')
        case 'not-a-repo': return t('gitNotARepo')
        default: return t('gitFailed', { message: result.message ?? '' })
      }
    }

    /**
     * Why an explicit pull left the existing repository listing unchanged.
     * @param t - namespace-bound translate.
     * @param result - the Host's refusal.
     * @returns the compact line shown below the toolbar.
     */
    function gitPullReason(t, result) {
      switch (result.reason) {
        case 'detached-head': return t('gitPullDetached')
        case 'no-upstream': return t('gitPullNoUpstream')
        case 'timed-out': return t('gitPullTimedOut')
        case 'no-cwd':
        case 'no-dir':
        case 'no-git':
        case 'not-a-repo': return gitReason(t, result)
        default: return t('gitPullFailed', { message: result.message ?? '' })
      }
    }

    /**
     * Why discarding the selected changes did not happen.
     * @param t - namespace-bound translate.
     * @param result - the Host's refusal.
     * @returns the line shown below the toolbar.
     */
    function gitDiscardReason(t, result) {
      switch (result.reason) {
        case 'no-cwd':
        case 'no-dir':
        case 'no-git':
        case 'not-a-repo': return gitReason(t, result)
        default: return t('gitDiscardFailed', { message: result.message ?? result.reason ?? '' })
      }
    }

    /**
     * A commit's date as this machine writes dates; the Host sends ISO 8601.
     * @param iso - the author date as Git reported it.
     * @returns the date to show, or the raw value when it cannot be parsed.
     */
    function formatCommitDate(iso) {
      const at = new Date(iso)
      return Number.isNaN(at.getTime()) ? iso : at.toLocaleString()
    }

    /** The header lines `git diff` writes before the first hunk. */
    const DIFF_HEADER_PREFIXES = [
      'diff ', 'index ', 'new file ', 'deleted file ', 'old mode ', 'new mode ',
      'similarity index ', 'rename ', 'copy ', 'Binary files ',
    ]

    /**
     * What one diff line is, which is what colors it.
     *
     * The two file headers start with the same characters as an added and a
     * removed line, so they are recognized first and shown as headers.
     * @param line - one line of a unified diff.
     * @returns the tone suffix of its class name.
     */
    function diffTone(line) {
      if (line.startsWith('@@')) return 'hunk'
      if (line.startsWith('+++') || line.startsWith('---')) return 'meta'
      if (DIFF_HEADER_PREFIXES.some((prefix) => line.startsWith(prefix))) return 'meta'
      if (line.startsWith('+')) return 'add'
      if (line.startsWith('-')) return 'del'
      return 'context'
    }

    /**
     * Split a unified diff into the lines the page draws.
     * @param text - the diff the Host sent.
     * @returns one `{ text, tone }` per line, in order.
     */
    function diffLines(text) {
      const body = text.endsWith('\n') ? text.slice(0, -1) : text
      if (body === '') return []
      return body.split('\n').map((line) => ({ text: line, tone: diffTone(line) }))
    }

    /**
     * The Git page: the Session's working directory, its uncommitted changes on
     * the left, and its commits on the right. Double-clicking either kind of
     * row replaces both columns with what that row is about — one file's diff, or
     * one commit's changed files — and a back button returns.
     *
     * The history column holds one page of commits and reads the next one when
     * its end comes into view, so the list keeps going rather than stopping at
     * the first page; the select under its heading narrows the whole list to one
     * author. Both are reads of the same list, so a page that a filter or a
     * refresh has replaced is dropped rather than appended.
     *
     * The upstream badge refreshes one remote-tracking ref without moving local
     * work. Pull is the only action that changes the branch, and discarding the
     * picked rows is the only one that throws work away: the column's Select
     * button is what puts the boxes on screen, the discard restores those rows
     * from what `HEAD` holds, and it arms on the first click and acts on the
     * second. Nothing here stages, commits, or pushes. The working directory
     * comes from the Session rather than from a setting, so the page follows
     * whichever project the conversation is in.
     * @param props - slot props plus the injected `load`, `loadCommits`,
     *   `loadRemote`, `pull`, `discard`, `loadDiff`, and `loadCommit` callbacks.
     * @returns the two columns, the open detail, or the line explaining why there
     *   is neither.
     */
    function GitPanel(props) {
      const { t, sessionId } = props
      const cwd = props.useSessions((sessions) => sessions.byId[sessionId]?.cwd)
      // Read at render time and closed over by the click: a message sent while a
      // turn is already running joins the queue behind it rather than starting one.
      const running = props.useSessions((sessions) => sessions.byId[sessionId]?.running === true)
      const { tab } = props.useTabInfo()
      const [state, setState] = React.useState({ phase: 'loading' })
      const [attempt, setAttempt] = React.useState(0)
      const [send, setSend] = React.useState({ phase: 'idle' })
      const [pull, setPull] = React.useState({ phase: 'idle' })
      const pullController = React.useRef(undefined)
      const discardController = React.useRef(undefined)
      // What has taken the two columns' place: `undefined` is the listing, and
      // anything else names one row's subject and how its read is going.
      const [detail, setDetail] = React.useState(undefined)
      // The history column's author filter, and its own page of commits: an
      // undefined `list` is the listing's first page, which is the one the column
      // shows until a filter or a further page replaces it.
      const [author, setAuthor] = React.useState('')
      const [history, setHistory] = React.useState({ author: '', list: undefined, more: false, phase: 'idle' })
      const historyController = React.useRef(undefined)
      // What the filter the column is showing is, for reads that were started
      // before it and land after it: the listing's own answer must not put an
      // unfiltered page under a heading that says otherwise.
      const authorRef = React.useRef('')
      React.useEffect(() => { authorRef.current = author }, [author])
      /** A listing that settled: every read of the column belongs to it from here. */
      const [listingRev, setListingRev] = React.useState(0)
      // Which changed files the person picked, by path, the discard that is
      // waiting for its confirmation or running, and whether the column is in
      // selection mode at all. Selecting belongs to the listing on screen rather
      // than to the repository: a path the refreshed listing no longer holds is
      // not a row any more, so it is never discarded either. The mode is off by
      // default — the column is a listing first — and the heading's Select button
      // is what turns the boxes on.
      const [picked, setPicked] = React.useState(new Set())
      const [discard, setDiscard] = React.useState({ phase: 'idle' })
      const [picking, setPicking] = React.useState(false)
      // The row a Shift-click measures the range it extends from.
      const pickAnchor = React.useRef(undefined)

      /**
       * Put the history column back on the listing's own first page.
       *
       * A listing and a pull both answer with one repository's first page, so
       * whatever page was read before them is stale; a filter that is still in
       * force is read again from that listing rather than left showing rows that
       * belong to the one before it.
       * @param forAuthor - the author filter the listing is being seeded under.
       */
      const seedHistory = (forAuthor) => {
        historyController.current?.abort()
        historyController.current = undefined
        setHistory(forAuthor === ''
          ? { author: '', list: undefined, more: false, phase: 'idle' }
          : { author: forAuthor, list: [], more: false, phase: 'loading' })
      }

      // Three things move this read: the Session's working directory, the refresh
      // button's `attempt`, and the tab's navigation revision — choosing the pet's
      // menu entry again reopens this same tab, which is what makes that refresh too.
      React.useEffect(() => {
        if (cwd === undefined || cwd === '') {
          setState({ phase: 'settled', result: { ok: false, reason: 'no-cwd' } })
          return undefined
        }
        const controller = new AbortController()
        setState({ phase: 'loading' })
        props.load(cwd, controller.signal).then(
          (result) => {
            if (controller.signal.aborted) return
            if (!result.ok) {
              setState({ phase: 'settled', result })
              return
            }
            setState({ phase: 'settled', result, remote: { phase: 'loading' } })
            // The listing carries the column's first page, so it is what the
            // column shows from here; a chosen author is read again below, once
            // this listing has replaced whatever page was on screen.
            seedHistory(authorRef.current)
            setListingRev((value) => value + 1)
            void props.loadRemote(result.root, controller.signal).then(
              (remoteResult) => {
                if (controller.signal.aborted) return
                setState((current) => current.result?.root === result.root
                  ? { ...current, remote: { phase: 'settled', result: remoteResult } }
                  : current)
              },
              (error) => {
                if (controller.signal.aborted) return
                setState((current) => current.result?.root === result.root
                  ? { ...current, remote: { phase: 'failed', error } }
                  : current)
              })
          },
          (error) => { if (!controller.signal.aborted) setState({ phase: 'failed', error }) })
        return () => { controller.abort(); historyController.current?.abort() }
      }, [cwd, tab.navigation.revision, attempt])

      /**
       * Read one page of the history column: the first page of an author's own
       * list, or the page after the rows on screen.
       *
       * One read at a time: a newer one aborts the one before it, so a page that
       * a filter or a refresh has already replaced cannot land on top of it.
       * @param who - the author identity to keep, or empty for every author.
       * @param skip - how many commits the column already shows.
       * @param append - whether the page extends the list rather than replacing it.
       */
      const readHistory = (who, skip, append) => {
        if (cwd === undefined || cwd === '') return
        const controller = new AbortController()
        historyController.current?.abort()
        historyController.current = controller
        const base = history.list ?? loaded?.commits ?? []
        setHistory((current) => ({
          author: who,
          list: append ? current.list ?? base : [],
          more: append && current.more,
          phase: 'loading',
        }))
        props.loadCommits(cwd, skip, who, controller.signal).then(
          (page) => {
            if (controller.signal.aborted) return
            historyController.current = undefined
            if (page.ok !== true) {
              // The repository became unreadable under the column: the rows
              // already read stay where they are, with the reason beneath them.
              setHistory((current) => ({ ...current, phase: 'refused', refused: page, more: true }))
              return
            }
            setHistory((current) => ({
              author: who,
              list: append ? [...current.list ?? base, ...page.commits] : page.commits,
              more: page.hasMore === true,
              phase: 'idle',
            }))
          },
          (error) => {
            if (controller.signal.aborted) return
            historyController.current = undefined
            // Keeping the rows and leaving the way forward is what makes a failed
            // page a retry rather than an empty column.
            setHistory((current) => ({ ...current, phase: 'failed', error, more: true }))
          })
      }

      // A listing that lands while an author is chosen is what that author's page
      // belongs to — a refresh, a pull, another repository — so it is read again
      // from that listing. An author this history does not have is dropped: a
      // filter nothing can match would only ever show an empty column.
      React.useEffect(() => {
        if (author === '' || loaded === undefined) return undefined
        if (!(loaded.authors ?? []).some((entry) => entry.id === author)) {
          setAuthor('')
          seedHistory('')
          return undefined
        }
        readHistory(author, 0, false)
        return undefined
      }, [listingRev])

      // The detail is read once, when a row is double-clicked or when the refresh
      // button re-arms it: the row it belongs to is its identity, so an answer
      // that arrives after another row was opened is dropped rather than shown.
      React.useEffect(() => {
        if (detail === undefined || detail.phase !== 'loading') return undefined
        const controller = new AbortController()
        /** Whether a later state is still the detail this read was started for. */
        const mine = (current) => current !== undefined && current.kind === detail.kind
          && (detail.kind === 'diff' ? current.path === detail.path : current.hash === detail.hash)
        const settle = (patch) => {
          if (controller.signal.aborted) return
          setDetail((current) => (mine(current) ? { ...current, ...patch } : current))
        }
        const read = detail.kind === 'diff'
          ? props.loadDiff(detail.root, detail.path, controller.signal)
          : props.loadCommit(detail.root, detail.hash, controller.signal)
        read.then(
          (result) => { settle({ phase: 'settled', result }) },
          (error) => { settle({ phase: 'failed', error }) })
        return () => { controller.abort() }
      }, [detail?.kind, detail?.path, detail?.hash, detail?.phase])

      // A different working directory is a different repository: a detail that
      // belonged to the last one says nothing about this one, and neither does a
      // selection — the rows it named are not on screen any more, and the column
      // goes back to being a plain listing.
      React.useEffect(() => {
        pullController.current?.abort()
        pullController.current = undefined
        discardController.current?.abort()
        discardController.current = undefined
        setPull({ phase: 'idle' })
        setDiscard({ phase: 'idle' })
        setPicked(new Set())
        setPicking(false)
        setDetail(undefined)
      }, [cwd])
      React.useEffect(() => () => {
        pullController.current?.abort()
        discardController.current?.abort()
      }, [])

      const reload = () => {
        // Refreshing re-reads what is on screen, which is the detail while one is open.
        setPull({ phase: 'idle' })
        setDetail((current) => (current === undefined ? current : { ...current, phase: 'loading' }))
        setAttempt((value) => value + 1)
      }
      const result = state.phase === 'settled' ? state.result : undefined
      const loaded = result?.ok === true ? result : undefined
      const note = (text) => h('p', { className: 'dli-git-note' }, text)
      // The rows the changes column draws, and the ones the person picked out of
      // them. The picked set is filtered through the listing rather than trusted:
      // a path a refresh or a discard took off the screen is not a row any more,
      // so it is neither counted nor named on the route.
      const changes = loaded?.changes ?? []
      const pickedChanges = changes.filter((change) => picked.has(change.path))

      /** Fast-forward the current branch, then replace the listing with the Host's fresh answer. */
      const pullLatest = () => {
        if (loaded === undefined || pull.phase === 'pulling' || cwd === undefined || cwd === '') return
        const controller = new AbortController()
        pullController.current?.abort()
        pullController.current = controller
        setPull({ phase: 'pulling' })
        void props.pull(cwd, controller.signal).then(
          (outcome) => {
            if (controller.signal.aborted) return
            pullController.current = undefined
            if (outcome.ok) {
              setState({
                phase: 'settled',
                result: outcome,
                remote: { phase: 'settled', result: { ok: true, relation: 'up-to-date', behind: 0 } },
              })
              // A pull answers with a fresh listing, which is the column's new
              // first page: the rows read before it belong to the old history.
              seedHistory(authorRef.current)
              setListingRev((value) => value + 1)
              setDetail(undefined)
              setPull({ phase: 'done', updated: outcome.updated === true })
            } else {
              setPull({ phase: 'failed', result: outcome })
            }
          },
          (error) => {
            if (controller.signal.aborted) return
            pullController.current = undefined
            setPull({ phase: 'failed', result: { reason: 'failed', message: String(error?.message ?? error) } })
          })
      }
      const pullLabel = () => {
        if (pull.phase === 'pulling') return t('gitPulling')
        if (pull.phase === 'done') return t(pull.updated ? 'gitPulled' : 'gitUpToDate')
        return t('gitPull')
      }

      /** Current upstream comparison, shown beside the recent-commits heading. */
      const remoteBadge = () => {
        if (loaded === undefined) return null
        const remote = state.remote
        let label = t('gitRemoteChecking')
        let tone = 'muted'
        let title
        if (remote?.phase === 'failed') {
          label = t('gitRemoteUnknown')
          tone = 'error'
          title = t('gitRemoteFailed', { message: String(remote.error?.message ?? remote.error) })
        } else if (remote?.phase === 'settled') {
          const status = remote.result
          if (status.ok) {
            if (status.relation === 'behind') {
              label = t('gitRemoteBehind', { count: status.behind })
              tone = 'warn'
            } else if (status.relation === 'diverged') {
              label = t('gitRemoteDiverged', { count: status.behind })
              tone = 'error'
            } else {
              label = t('gitRemoteCurrent')
              tone = 'success'
            }
          } else if (status.reason === 'no-upstream') {
            label = t('gitRemoteNoUpstream')
          } else if (status.reason === 'detached-head') {
            label = t('gitRemoteDetached')
          } else {
            label = t('gitRemoteUnknown')
            tone = 'error'
            title = t('gitRemoteFailed', { message: status.message ?? status.reason })
          }
        }
        return h('span', {
          className: 'dli-git-remote', 'data-tone': tone, title: title ?? label,
          role: 'status', 'aria-live': 'polite',
        }, label)
      }

      /**
       * Put the instruction in the conversation. The Host admits it as an ordinary
       * user turn, so the agent reads it beside the rest of the conversation and
       * performs it with its own tools; the page only reports what came back.
       */
      const submit = () => {
        if (send.phase === 'sending') return
        setSend({ phase: 'sending' })
        void props.sendPrompt(COMMIT_AND_PUSH_PROMPT).then((outcome) => {
          setSend(outcome.ok
            ? { phase: 'sent', queued: running }
            : { phase: 'failed', reason: outcome.reason, message: outcome.message })
        })
      }
      const sendLabel = () => {
        switch (send.phase) {
          case 'sending': return t('gitSending')
          case 'sent': return send.queued ? t('gitQueued') : t('gitSent')
          default: return t('gitCommitAndPush')
        }
      }
      const bar = h('div', { className: 'dli-git-bar' },
        h('span', { className: 'dli-git-route', title: loaded?.root ?? cwd ?? '' }, loaded?.root ?? cwd ?? ''),
        loaded === undefined || loaded.branch === ''
          ? null
          : h('span', { className: 'dli-git-branch' }, t('gitBranch', { name: loaded.branch })),
        h('button', {
          type: 'button', className: 'dli-git-refresh', onClick: reload,
          disabled: state.phase === 'loading' || pull.phase === 'pulling',
        }, t('gitRefresh')),
        h('button', {
          type: 'button', className: 'dli-git-pull', onClick: pullLatest,
          disabled: loaded === undefined || state.phase === 'loading' || state.remote?.phase === 'loading'
            || pull.phase === 'pulling',
        }, pullLabel()),
        h('button', {
          type: 'button', className: 'dli-git-send', onClick: submit,
          // Nothing to say about a directory whose state could not be read.
          disabled: loaded === undefined || send.phase === 'sending' || pull.phase === 'pulling',
          'data-sent': send.phase === 'sent' ? 'true' : undefined,
        }, sendLabel()))
      const sendNote = send.phase !== 'failed' ? null
        : note(send.reason === 'no-channel'
          ? t('gitSendNoChannel')
          : t('gitSendFailed', { message: send.message }))
      const pullNote = pull.phase === 'failed' ? note(gitPullReason(t, pull.result)) : null

      /**
       * Add or drop one changed file, or — with Shift held — the run of rows
       * between it and the row that was clicked last.
       * @param change - the row's own entry from the listing.
       * @param index - the row's position in the listing, which is what a range counts.
       * @param extend - whether the click held Shift.
       */
      const pickChange = (change, index, extend) => {
        setDiscard({ phase: 'idle' })
        setPicked((current) => {
          const next = new Set(current)
          const on = !next.has(change.path)
          const anchor = extend ? pickAnchor.current ?? index : index
          const [from, to] = anchor <= index ? [anchor, index] : [index, anchor]
          for (let at = from; at <= to; at += 1) {
            const path = changes[at]?.path
            if (path === undefined) continue
            if (on) next.add(path)
            else next.delete(path)
          }
          pickAnchor.current = index
          return next
        })
      }

      /** Pick every changed file, or drop the whole selection. */
      const pickAll = () => {
        setDiscard({ phase: 'idle' })
        const every = changes.map((change) => change.path)
        setPicked((current) => (every.every((path) => current.has(path)) ? new Set() : new Set(every)))
      }

      /** Restore the picked changes, which is the only action here that throws work away. */
      const discardChanges = () => {
        if (loaded === undefined || discard.phase === 'discarding' || pickedChanges.length === 0) return
        const controller = new AbortController()
        discardController.current?.abort()
        discardController.current = controller
        // A rename is named by both of its ends: the Host restores the path it
        // came from and removes the one it has now.
        const entries = pickedChanges.map((change) => (change.from === undefined
          ? { path: change.path }
          : { path: change.path, from: change.from }))
        setDiscard({ phase: 'discarding' })
        void props.discard(loaded.root, entries, controller.signal).then(
          (outcome) => {
            if (controller.signal.aborted) return
            discardController.current = undefined
            if (!outcome.ok) {
              setDiscard({ phase: 'failed', result: outcome })
              return
            }
            // The answer is the refreshed listing, so the column shows what is
            // left rather than what this half believes it discarded. A discard
            // leaves the history and the upstream comparison where they were.
            setState((current) => (current.result === undefined ? current : { ...current, result: outcome }))
            setPicked(new Set())
            // The action is done, so the column goes back to the plain listing it
            // is by default; the note below says what happened.
            setPicking(false)
            setDiscard({
              phase: 'done',
              count: (outcome.discarded ?? []).length,
              clean: (outcome.clean ?? []).length,
            })
          },
          (error) => {
            if (controller.signal.aborted) return
            discardController.current = undefined
            setDiscard({ phase: 'failed', result: { reason: 'failed', message: String(error?.message ?? error) } })
          })
      }

      /**
       * Enter selection mode, or leave it. Leaving drops the selection with the
       * boxes, so the column cannot come back with rows already picked out.
       * @param on - whether the boxes are to be shown.
       */
      const togglePicking = (on) => {
        setPicking(on)
        setPicked(new Set())
        setDiscard({ phase: 'idle' })
      }

      /** The heading's pick-everything box, which is neither on nor off while only some rows are picked. */
      const pickAllBox = () => {
        if (changes.length === 0) return null
        const all = pickedChanges.length === changes.length
        return h('input', {
          type: 'checkbox',
          className: 'dli-git-pick dli-git-pick-all',
          checked: all,
          title: t('gitPickAll'),
          'aria-label': t('gitPickAll'),
          ref: (node) => { if (node !== null) node.indeterminate = pickedChanges.length > 0 && !all },
          onChange: pickAll,
        })
      }

      /** The control that discards the picked rows: it arms on the click, and the confirm line acts. */
      const discardButton = () => (loaded === undefined ? null : h('button', {
        type: 'button', className: 'dli-git-discard',
        disabled: pickedChanges.length === 0 || discard.phase === 'discarding',
        onClick: () => { setDiscard({ phase: 'confirm' }) },
      }, discard.phase === 'discarding' ? t('gitDiscarding')
        : pickedChanges.length === 0 ? t('gitDiscard')
          : t('gitDiscardCount', { count: pickedChanges.length })))

      /** The heading's one way into selection mode, while the column is a listing. */
      const selectButton = () => h('button', {
        type: 'button', className: 'dli-git-select',
        onClick: () => { togglePicking(true) },
      }, t('gitSelect'))

      /**
       * What selection mode puts under the changes heading: the box that picks
       * every row at once, the action that discards what is picked, and the way
       * back to the plain listing. It is a row of its own rather than part of the
       * heading because a narrow column has no room for all three there — the
       * same reason the history column keeps its author filter on one.
       */
      const pickRow = () => h('div', { className: 'dli-git-filter dli-git-picks' },
        h('label', { className: 'dli-git-pick-label' }, pickAllBox(), h('span', null, t('gitPickAll'))),
        discardButton(),
        h('button', {
          type: 'button', className: 'dli-git-select',
          onClick: () => { togglePicking(false) },
        }, t('gitSelectExit')))

      /** What the discard is asking, doing, or has just done. */
      const discardNote = () => {
        switch (discard.phase) {
          case 'idle': return null
          case 'discarding': return note(t('gitDiscarding'))
          case 'done': return note(discard.clean === 0
            ? t('gitDiscarded', { count: discard.count })
            : `${t('gitDiscarded', { count: discard.count })}${t('gitDiscardedClean', { count: discard.clean })}`)
          case 'confirm': return h('div', { className: 'dli-git-confirm' },
            h('span', { className: 'dli-git-confirm-text' }, t('gitDiscardConfirm', { count: pickedChanges.length })),
            h('button', {
              type: 'button', className: 'dli-git-confirm-yes',
              disabled: pickedChanges.length === 0, onClick: discardChanges,
            }, t('gitDiscardYes')),
            h('button', {
              type: 'button', className: 'dli-git-confirm-no',
              onClick: () => { setDiscard({ phase: 'idle' }) },
            }, t('gitDiscardCancel')))
          default: return note(gitDiscardReason(t, discard.result))
        }
      }

      /**
       * One of the two columns: its heading, what sits under the heading, and the
       * rows in their own scrollport.
       * @param title - the column's name.
       * @param count - how many rows it currently holds.
       * @param rows - the rows, or the line explaining why there are none.
       * @param status - the upstream badge, when the column carries one.
       * @param options - the heading's own action, the row under the heading, and
       *   the scrollport's own ref, which the history column needs for the next
       *   page.
       * @returns the column.
       */
      const column = (title, count, rows, status, options = {}) => h('section', { className: 'dli-git-col' },
        h('div', { className: 'dli-git-head' },
          h('span', { className: 'dli-git-title' }, title),
          status,
          h('span', { className: 'dli-git-count' }, String(count)),
          options.action ?? null),
        options.filter ?? null,
        h('div', { className: 'dli-git-list', ref: options.listRef }, rows))

      // The history column as the filter on screen sees it: a page read for
      // another author belongs to that author, not to this one.
      const historyMine = history.author === author
      const commitRows = !historyMine ? [] : history.list ?? loaded?.commits ?? []
      const moreCommits = historyMine
        && (history.list === undefined ? loaded?.hasMoreCommits === true : history.more)
      const commitPhase = historyMine ? history.phase : 'loading'
      const listNode = React.useRef(undefined)
      const moreNode = React.useRef(undefined)

      /** Ask for the page after the rows on screen. */
      const loadMore = () => {
        if (commitPhase === 'loading' || !moreCommits) return
        readHistory(author, commitRows.length, true)
      }

      // Reaching the end of the list is how the next page is asked for: the
      // sentinel lives inside the scrollport, so scrolling to it reads on before
      // the reader has to ask. The button in that row is the same read for a
      // pointer that arrived some other way.
      React.useEffect(() => {
        const node = moreNode.current
        if (node === undefined || node === null || typeof IntersectionObserver !== 'function') return undefined
        const observer = new IntersectionObserver((entries) => {
          if (entries.some((entry) => entry.isIntersecting)) loadMore()
        }, { root: listNode.current ?? null })
        observer.observe(node)
        return () => { observer.disconnect() }
      }, [moreCommits, commitPhase, commitRows.length, author, loaded])

      /**
       * Narrow the history column to one author, or put every author back.
       * @param who - the identity the Host listed, or empty for all of them.
       */
      const chooseAuthor = (who) => {
        if (who === author) return
        setAuthor(who)
        // Every author again is the listing's own first page, which is already in
        // hand; one author is that author's first page, read from here.
        if (who === '') seedHistory('')
        else readHistory(who, 0, false)
      }

      /** The author filter, once the Host has named the authors of this history. */
      const authorFilter = () => {
        const authors = loaded?.authors ?? []
        if (authors.length === 0) return null
        return h('div', { className: 'dli-git-filter' },
          h('select', {
            className: 'dli-git-author', value: author,
            'aria-label': t('gitAuthorFilter'), title: t('gitAuthorFilter'),
            onChange: (event) => { chooseAuthor(event.target.value) },
          },
          h('option', { value: '' }, t('gitAuthorAll')),
          authors.map((entry) => h('option', {
            key: entry.id,
            value: entry.id,
            // The identity is what the filter matches on; the address beside it
            // is what tells two people with one name apart on hover.
            title: entry.email === '' ? entry.name : `${entry.name} <${entry.email}>`,
          }, t('gitAuthorOption', { name: entry.name, count: entry.commits })))))
      }

      /** The end of the history column: the next page, and how asking for it went. */
      const moreRow = () => h('div', { className: 'dli-git-more', ref: moreNode },
        h('button', {
          type: 'button', className: 'dli-git-more-button', disabled: commitPhase === 'loading',
          onClick: loadMore,
        }, commitPhase === 'loading' ? t('gitMoreLoading')
          : commitPhase === 'idle' ? t('gitMore') : t('gitMoreRetry')),
        commitPhase === 'failed'
          ? h('span', { className: 'dli-git-more-note' },
            t('gitMoreFailed', { message: String(history.error?.message ?? history.error) }))
          : null,
        commitPhase === 'refused'
          ? h('span', { className: 'dli-git-more-note' }, gitReason(t, history.refused))
          : null)

      /**
       * Open one changed file's diff, replacing the two columns.
       * @param change - the row's own entry from the listing.
       */
      const openDiff = (change) => {
        setDetail({ kind: 'diff', phase: 'loading', root: loaded?.root ?? '', path: change.path, status: change.status })
      }

      /**
       * Open one commit's changed files, replacing the two columns.
       * @param commit - the row's own entry from the listing.
       */
      const openCommit = (commit) => {
        setDetail({ kind: 'commit', phase: 'loading', root: loaded?.root ?? '', hash: commit.hash, commit })
      }

      /** The open detail's header: the way back, then what it is about. */
      const detailHead = () => {
        const back = h('button', {
          type: 'button', className: 'dli-git-detail-back', onClick: () => { setDetail(undefined) },
        }, t('gitDiffBack'))
        if (detail.kind === 'diff') {
          const view = detail.status === undefined ? undefined : describeChange(t, detail.status)
          return h('div', { className: 'dli-git-detail-head' },
            back,
            view === undefined ? null : h('span', { className: `dli-git-badge dli-git-badge-${view.tone}` }, view.label),
            h('span', { className: 'dli-git-detail-title', title: detail.path }, detail.path))
        }
        // The commit's own words lead, as they do in the column this was opened
        // from, with the count and the hash it names beside them.
        const count = detail.phase === 'settled' && detail.result?.ok === true
          ? h('span', { className: 'dli-git-count' }, t('gitCommitFiles', { count: detail.result.files.length }))
          : null
        return h('div', { className: 'dli-git-detail-head' },
          back,
          h('span', { className: 'dli-git-detail-title', title: detail.commit.subject }, detail.commit.subject),
          count,
          h('span', { className: 'dli-git-short' }, detail.commit.short))
      }

      /** One file the open commit touched. */
      const commitFile = (file, index) => {
        const view = describeCommitFile(t, file.status)
        return h('div', { className: 'dli-git-row', key: `${index}:${file.path}` },
          h('span', { className: `dli-git-badge dli-git-badge-${view.tone}` }, view.label),
          h('span', { className: 'dli-git-path', title: file.path }, file.path),
          // A rename is one row rather than two: the path it has now, and the one
          // it came from beside it.
          file.from === undefined
            ? null
            : h('span', { className: 'dli-git-from', title: file.from }, `← ${file.from}`))
      }

      /** What the open detail says: one file's diff text, or one commit's files. */
      const detailContent = () => {
        if (detail.phase === 'loading') {
          return note(t(detail.kind === 'diff' ? 'gitDiffLoading' : 'gitCommitLoading'))
        }
        if (detail.phase === 'failed') {
          return note(t('gitFailed', { message: String(detail.error?.message ?? detail.error) }))
        }
        const result = detail.result
        if (result?.ok !== true) return note(gitReason(t, result ?? {}))
        if (detail.kind === 'commit') {
          return result.files.length === 0
            ? note(t('gitCommitEmpty'))
            : h('div', { className: 'dli-git-detail-body' }, result.files.map(commitFile))
        }
        const lines = diffLines(result.text)
        if (lines.length === 0) return note(t('gitDiffEmpty'))
        // The cut is a line of the diff like any other, so the reader sees why
        // the text stops where it does.
        const rows = result.truncated === true
          ? [{ text: t('gitDiffTruncated'), tone: 'meta' }, ...lines]
          : lines
        return h('div', { className: 'dli-git-diff-body' },
          rows.map((line, index) => h('div', {
            className: `dli-git-diff-line dli-git-diff-${line.tone}`, key: index,
          }, line.text)))
      }

      const body = () => {
        // The detail is the same question about one row, so it takes both
        // columns' room rather than sitting beside them.
        if (detail !== undefined) {
          return h('section', { className: 'dli-git-detail' }, detailHead(), detailContent())
        }
        if (state.phase === 'failed') {
          return note(t('gitFailed', { message: String(state.error?.message ?? state.error) }))
        }
        if (result === undefined) return note(t('gitLoading'))
        if (loaded === undefined) return note(gitReason(t, result))
        const changeRows = changes.map((change, index) => {
          const view = describeChange(t, change.status)
          const isPicked = picked.has(change.path)
          return h('div', {
            className: 'dli-git-row',
            key: `${index}:${change.path}`,
            'data-picked': isPicked ? 'true' : undefined,
            // The path stays in the tooltip because the column is narrow enough to
            // shorten it; the second line says what a click and a double-click do,
            // which is the only thing on this page that is not visible at a glance.
            title: `${change.path}\n${t('gitDiffHint')}`,
            // Outside selection mode a click picks nothing — the boxes are not on
            // screen, so a selection nobody can see would be a trap. In it the
            // whole row is the target, which is what makes picking several rows
            // quick, and a double-click still opens the diff because the two
            // clicks of it cancel each other out.
            onClick: picking ? (event) => { pickChange(change, index, event?.shiftKey === true) } : undefined,
            onDoubleClick: () => { openDiff(change) },
          },
          picking
            ? h('input', {
              type: 'checkbox',
              className: 'dli-git-pick',
              checked: isPicked,
              'aria-label': t('gitPickFile', { path: change.path }),
              // The row's own click does the picking, so the box must not toggle
              // it a second time; its change is the keyboard-and-screen-reader path.
              onClick: (event) => { event?.stopPropagation?.() },
              onChange: () => { pickChange(change, index, false) },
            })
            : null,
          h('span', { className: `dli-git-badge dli-git-badge-${view.tone}` }, view.label),
          h('span', { className: 'dli-git-path' }, change.path),
          view.staged ? h('span', { className: 'dli-git-staged' }, t('gitStaged')) : null)
        })
        const commits = commitRows.map((commit) => h('div', {
          className: 'dli-git-commit',
          key: commit.hash,
          title: `${commit.subject}\n${t('gitCommitHint')}`,
          onDoubleClick: () => { openCommit(commit) },
        },
        // The message leads and wraps: it is what the reader scans for, while the
        // hash under it is a reference to copy rather than the headline.
        h('div', { className: 'dli-git-subject' }, commit.subject),
        h('div', { className: 'dli-git-hash' }, commit.short),
        h('div', { className: 'dli-git-byline' }, `${commit.author} · ${formatCommitDate(commit.date)}`)))
        // An empty column says which kind of empty it is: a history with nothing
        // in it at all, one this author never wrote in, or a page still on its way.
        const commitBody = commits.length > 0
          ? (moreCommits || commitPhase !== 'idle' ? [...commits, moreRow()] : commits)
          : note(commitPhase === 'loading' ? t('gitLoading')
            : commitPhase === 'refused' ? gitReason(t, history.refused)
            : commitPhase === 'failed'
              ? t('gitMoreFailed', { message: String(history.error?.message ?? history.error) })
              : author === '' ? t('gitEmptyCommits') : t('gitEmptyAuthor'))
        return h('div', { className: 'dli-git-cols' },
          column(t('gitChanges'), changes.length,
            changeRows.length === 0 ? note(t('gitEmptyChanges')) : changeRows,
            undefined, {
              // The way in stays in the heading; everything the mode needs sits on
              // the row it adds below, where a narrow column has room for it.
              action: picking ? null : selectButton(),
              filter: picking ? pickRow() : null,
            }),
          column(t('gitCommits'), commitRows.length, commitBody, remoteBadge(), {
            filter: authorFilter(), listRef: listNode,
          }))
      }

      return h('div', { className: 'dli-git' }, bar, pullNote, sendNote, discardNote(), body())
    }

    // ---- listening mode -----------------------------------------------------
    //
    // A surface of this window, not of the desktop: opening it covers the page
    // while the DSH window behind it is untouched. The picture is this machine's
    // desktop wallpaper, served by the Host because the page has no filesystem;
    // the bars follow the pet's own playback level, which arrives on the Host's
    // level stream because the page cannot read audio from another process.

    /** How many bars one ring holds. */
    const LISTENING_BARS = 108

    /** The overlay's open state, owned outside React so the pet's menu opens it. */
    let listeningOpen = false
    const listeningListeners = new Set()

    /**
     * Subscribe to the overlay's open state.
     * @param listener - called after every change.
     * @returns the unsubscribe function.
     */
    function subscribeListening(listener) {
      listeningListeners.add(listener)
      return () => { listeningListeners.delete(listener) }
    }

    /** @returns whether the listening mode is open right now. */
    function listeningIsOpen() {
      return listeningOpen
    }

    /**
     * Hide or restore the Desktop's caption strip - the Application and Edit menus
     * the preload mounts above this page - while the mode covers the window. The
     * strip is hidden inline and important as well as through the stylesheet: its
     * own shadow tree sets its display, and an inline declaration settles that
     * comparison whatever order the browser applies the two in.
     * @param hidden - whether the strip should be out of the way.
     */
    function setCaptionHidden(hidden) {
      if (typeof document === 'undefined') return
      const root = document.documentElement
      if (root !== undefined && root !== null) {
        if (hidden) root.setAttribute('data-dsh-listening', '')
        else root.removeAttribute('data-dsh-listening')
      }
      if (typeof document.querySelectorAll !== 'function') return
      for (const menu of document.querySelectorAll('[data-windows-menu]')) {
        if (!(menu instanceof HTMLElement)) continue
        if (hidden) menu.style.setProperty('display', 'none', 'important')
        else menu.style.removeProperty('display')
      }
    }

    /**
     * Lift the shell's overlay layer - the container this stage is mounted in - over
     * the Desktop caption strip while the mode is open, and put it back afterwards.
     * The strip is mounted on <body> with a z-index of its own, and an overlay layer
     * nested inside the frame cannot rise above it by a stage's z-index alone.
     * @param lifted - whether the layer should sit above the strip.
     */
    function setOverlayLayerLifted(lifted) {
      if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return
      const layer = document.querySelector('[data-shell-overlay]')
      if (!(layer instanceof HTMLElement)) return
      if (lifted) layer.style.setProperty('z-index', '2000', 'important')
      else layer.style.removeProperty('z-index')
    }

    /**
     * Put the mode into one state and wake its subscribers.
     * @param next - the state the mode should be in.
     */
    function setListeningOpen(next) {
      if (listeningOpen === next) return
      listeningOpen = next
      // Hidden here rather than only in the stage's own effect: the command arrives
      // before React renders, and the strip is out of the way from that moment.
      setCaptionHidden(next)
      setOverlayLayerLifted(next)
      // The window's caption buttons belong to the window, and only fullscreen drops
      // them. The shell performs that transition on request, so the mode opens into
      // a picture with no chrome at all, and leaving it restores the window.
      setDesktopFullscreen(next)
      for (const listener of listeningListeners) listener()
    }

    /**
     * Ask the pet for one playback command. The audio is in that other process,
     * so this is the only way this page steers it.
     * @param action - `play`, `pause`, `next`, or `prev`.
     */
    function sendMusicCommand(action) {
      void fetch(`${MUSIC_COMMAND_PATH}?action=${encodeURIComponent(action)}`, { method: 'POST' })
        .catch((error) => { console.warn('little-icon: the playback command failed', error) })
    }

    /**
     * One clock reading as `mm:ss`.
     * @param ms - milliseconds, negative or unknown allowed.
     * @returns the text.
     */
    function formatListeningClock(ms) {
      if (!Number.isFinite(ms) || ms < 0) return '00:00'
      const total = Math.floor(ms / 1000)
      return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
    }

    /**
     * The fixed texture of every bar. A small deterministic generator, so two
     * opens of the mode draw the same ring rather than a new set of lengths.
     * @returns one weight per bar, 0.18 to 1.
     */
    function listeningTextures() {
      let seed = 20261028
      const texture = new Float32Array(LISTENING_BARS)
      for (let index = 0; index < LISTENING_BARS; index += 1) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff
        texture[index] = 0.18 + 0.82 * (seed / 0x7fffffff)
      }
      return texture
    }

    /** @returns whether the window is fullscreen right now, whichever path took it there. */
    function fullscreenOn() {
      if (typeof document === 'undefined') return false
      const root = document.documentElement
      return (document.fullscreenElement !== null && document.fullscreenElement !== undefined)
        || (root !== null && root !== undefined && root.hasAttribute('data-fullscreen'))
    }

    /**
     * @returns the Desktop shell's fullscreen control, or undefined in a browser tab
     * that has only the browser's own API.
     */
    function desktopFullscreenControl() {
      if (typeof window === 'undefined') return undefined
      const control = window.dshDesktop?.window
      if (control === undefined || control === null || typeof control.setFullscreen !== 'function') return undefined
      return control
    }

    /**
     * Ask the Desktop shell to enter or leave fullscreen, when this page runs inside
     * it. A browser tab has no such call and answers false. The shell owns the
     * transition, which is what lets a surface opened from a menu command reach the
     * real window state the browser refuses to grant without a gesture.
     * @param fullscreen - whether the window should be fullscreen.
     * @returns whether the shell took the request.
     */
    function setDesktopFullscreen(fullscreen) {
      const control = desktopFullscreenControl()
      if (control === undefined) return false
      try {
        void Promise.resolve(control.setFullscreen(fullscreen)).catch(() => {})
        return true
      } catch {
        return false
      }
    }

    /**
     * Switch the window between fullscreen and windowed. Fullscreen is the only
     * state that drops the window's own caption buttons, and the browser only grants
     * it from a gesture, so this is called from a click or a double click, or from
     * opening the mode, which the shell performs.
     */
    function toggleListeningFullscreen() {
      if (fullscreenOn()) {
        if (setDesktopFullscreen(false)) return
        if (typeof document.exitFullscreen === 'function') {
          try {
            Promise.resolve(document.exitFullscreen()).catch(() => {})
          } catch {
            // Nothing to leave.
          }
        }
        return
      }
      if (setDesktopFullscreen(true)) return
      if (typeof document.documentElement?.requestFullscreen === 'function') {
        try {
          Promise.resolve(document.documentElement.requestFullscreen()).catch(() => {})
        } catch {
          // A window that will not go fullscreen still shows the mode.
        }
      }
    }

    /**
     * The full-screen mode: the wallpaper, the words, the ring, and the transport.
     * @param props - the locale binding.
     * @returns the stage element.
     */
    function ListeningStage(props) {
      const t = props.t
      const canvasRef = React.useRef(null)
      const levelRef = React.useRef(0)
      const lastFrameRef = React.useRef(null)
      const startedRef = React.useRef(false)
      const [frame, setFrame] = React.useState(null)
      const [wallpaper, setWallpaper] = React.useState(true)
      const [clock, setClock] = React.useState({ position: 0, duration: 0 })
      const [fullscreen, setFullscreen] = React.useState(false)

      // The level stream. Opening it is also what asks the pet to start
      // measuring; closing it stops both.
      React.useEffect(() => {
        const stream = new EventSource(LEVEL_PATH)
        stream.onmessage = (event) => {
          let payload
          try {
            payload = JSON.parse(event.data)
          } catch {
            return
          }
          levelRef.current = typeof payload.level === 'number' ? payload.level : 0
          const next = {
            playing: payload.playing === true,
            title: String(payload.title ?? ''),
            artist: String(payload.artist ?? ''),
            positionMs: Number(payload.positionMs ?? 0),
            durationMs: Number(payload.durationMs ?? 0),
            at: typeof payload.at === 'number' ? payload.at : Date.now(),
          }
          lastFrameRef.current = next
          setFrame(next)
          // The mode is for listening: opening it while nothing plays starts
          // the music instead of showing a paused ring.
          if (!startedRef.current) {
            startedRef.current = true
            if (!next.playing) sendMusicCommand('play')
          }
        }
        return () => { stream.close() }
      }, [])

      // The clock. A frame carries a position and a timestamp, so a playing track
      // advances between frames without asking anything.
      React.useEffect(() => {
        const tick = setInterval(() => {
          const last = lastFrameRef.current
          if (last === null) return
          const elapsed = last.playing ? Date.now() - last.at : 0
          const position = last.positionMs + elapsed
          setClock({
            position: last.durationMs > 0 ? Math.min(last.durationMs, position) : position,
            duration: last.durationMs,
          })
        }, 250)
        return () => { clearInterval(tick) }
      }, [])

      // The ring: one canvas painted at the display's own rate, with the same
      // smoothing the pet's desktop surface used before the mode moved here.
      React.useEffect(() => {
        const canvas = canvasRef.current
        if (canvas === null) return undefined
        const context = canvas.getContext('2d')
        if (context === null) return undefined
        const texture = listeningTextures()
        const bars = new Float32Array(LISTENING_BARS)
        let energy = 0
        let ceiling = 0.05
        let clockAt = 0
        let lastAt = 0
        let stopped = false

        const paint = (time) => {
          if (stopped) return
          requestAnimationFrame(paint)
          if (lastAt === 0) lastAt = time
          const dt = Math.min(0.1, (time - lastAt) / 1000)
          lastAt = time
          clockAt += dt

          // The session meter reports a linear peak that can pass 1, so the
          // softening is a square root without a clamp: the lulls keep their
          // distance from the peaks, and the ceiling below turns whatever range
          // this track has into the full height of the ring.
          const peak = Math.max(0, levelRef.current)
          const value = Math.sqrt(peak)
          if (value > ceiling) ceiling = value
          else ceiling = Math.max(0.02, ceiling - dt * 0.10)
          const normalized = ceiling > 0.02 ? Math.min(1, value / ceiling) : 0
          energy += (normalized - energy) * (normalized > energy ? 0.5 : 0.10)

          const width = canvas.clientWidth
          const height = canvas.clientHeight
          const dpr = Math.min(2, window.devicePixelRatio || 1)
          if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
            canvas.width = Math.round(width * dpr)
            canvas.height = Math.round(height * dpr)
          }
          context.setTransform(dpr, 0, 0, dpr, 0, 0)
          context.clearRect(0, 0, width, height)

          const cx = width / 2
          const cy = height / 2
          const reach = Math.min(width, height) / 2
          const inner = reach * 0.64
          const span = reach * 0.30
          const glowRadius = reach * (0.70 + energy * 0.12)

          const glow = context.createRadialGradient(cx, cy, 0, cx, cy, glowRadius)
          glow.addColorStop(0, `rgba(120, 235, 255, ${0.10 + energy * 0.12})`)
          glow.addColorStop(1, 'rgba(120, 235, 255, 0)')
          context.fillStyle = glow
          context.beginPath()
          context.arc(cx, cy, glowRadius, 0, Math.PI * 2)
          context.fill()

          context.strokeStyle = 'rgba(255, 255, 255, 0.10)'
          context.lineWidth = 1
          context.beginPath()
          context.arc(cx, cy, inner - 10, 0, Math.PI * 2)
          context.stroke()

          context.lineCap = 'round'
          for (let index = 0; index < LISTENING_BARS; index += 1) {
            const wave = 0.5 + 0.5 * Math.sin(index * 0.42 - clockAt * 2.8)
            const target = Math.min(1, energy * (0.12 + 0.88 * texture[index] * (0.22 + 0.78 * wave)))
            bars[index] += (target - bars[index]) * (target > bars[index] ? 0.55 : 0.16)
            const angle = -Math.PI / 2 + index * (Math.PI * 2 / LISTENING_BARS)
            const length = span * (0.06 + bars[index] * 0.94)
            const cos = Math.cos(angle)
            const sin = Math.sin(angle)
            context.strokeStyle = `rgba(98, 225, 255, ${(60 + bars[index] * 180) / 255})`
            context.lineWidth = 3
            context.beginPath()
            context.moveTo(cx + cos * inner, cy + sin * inner)
            context.lineTo(cx + cos * (inner + length), cy + sin * (inner + length))
            context.stroke()
          }

          context.strokeStyle = 'rgba(120, 235, 255, 0.35)'
          context.lineWidth = 1.2
          context.beginPath()
          context.arc(cx, cy, inner - 22, 0, Math.PI * 2)
          context.stroke()
        }
        requestAnimationFrame(paint)
        return () => { stopped = true }
      }, [])

      // The keys the mode offers, said at the bottom of the screen.
      React.useEffect(() => {
        const onKey = (event) => {
          if (event.key === 'Escape') {
            setListeningOpen(false)
            event.preventDefault()
            return
          }
          if (event.key === ' ') {
            const last = lastFrameRef.current
            sendMusicCommand(last !== null && last.playing ? 'pause' : 'play')
            event.preventDefault()
            return
          }
          if (event.key === 'ArrowLeft') {
            sendMusicCommand('prev')
            event.preventDefault()
            return
          }
          if (event.key === 'ArrowRight') {
            sendMusicCommand('next')
            event.preventDefault()
          }
        }
        window.addEventListener('keydown', onKey)
        return () => { window.removeEventListener('keydown', onKey) }
      }, [])

      // A double click toggles the window fullscreen where the browser owns it, and
      // so does the transport's own button: the window's caption buttons are painted
      // over the page, so fullscreen is the only state that drops them. The Desktop
      // shell performs the transition itself when the mode opens, so it has nothing
      // to toggle here and the mode stays in the state it opened.
      React.useEffect(() => {
        if (desktopFullscreenControl() !== undefined) return undefined
        const toggle = (event) => {
          toggleListeningFullscreen()
          event.preventDefault()
        }
        window.addEventListener('dblclick', toggle)
        return () => {
          window.removeEventListener('dblclick', toggle)
          if (fullscreenOn() && typeof document.exitFullscreen === 'function') {
            try {
              Promise.resolve(document.exitFullscreen()).catch(() => {})
            } catch {
              // Nothing to leave.
            }
          }
        }
      }, [])

      // While the mode is open the Desktop caption strip is hidden, so the picture
      // reaches the top edge of the window; closing the mode puts the menus back.
      // Opening already hid it; this covers a stage that outlives a reload of the
      // strip, and the observer covers the preload mounting it after the mode opened.
      React.useEffect(() => {
        setCaptionHidden(true)
        const restore = () => { setCaptionHidden(true) }
        const observer = new MutationObserver(restore)
        if (typeof document !== 'undefined' && document.body !== null && document.body !== undefined) {
          observer.observe(document.body, { childList: true })
        }
        return () => {
          observer.disconnect()
          setCaptionHidden(false)
          setOverlayLayerLifted(false)
        }
      }, [])

      // Whether the window is fullscreen right now, so the transport's button says
      // what its click will do. A browser announces its own changes on `document`; the
      // Desktop shell publishes the window's state on the root element instead.
      React.useEffect(() => {
        const sync = () => { setFullscreen(fullscreenOn()) }
        sync()
        document.addEventListener('fullscreenchange', sync)
        const root = document.documentElement
        const observer = new MutationObserver(sync)
        if (root !== undefined && root !== null) observer.observe(root, { attributes: true, attributeFilter: ['data-fullscreen'] })
        return () => {
          document.removeEventListener('fullscreenchange', sync)
          observer.disconnect()
        }
      }, [])

      const title = frame === null ? '' : frame.title
      const artist = frame === null ? '' : frame.artist
      const playing = frame !== null && frame.playing
      const ratio = clock.duration > 0 ? Math.min(1, Math.max(0, clock.position / clock.duration)) : 0
      return h('div', { className: 'dli-listen' },
        wallpaper
          ? h('img', {
            className: 'dli-listen-image',
            src: WALLPAPER_PATH,
            alt: '',
            onError: () => { setWallpaper(false) },
          })
          : null,
        h('div', { className: 'dli-listen-wash' }),
        h('canvas', { className: 'dli-listen-canvas', ref: canvasRef }),
        h('div', { className: 'dli-listen-words' },
          h('div', { className: 'dli-listen-title' }, title === '' ? t('listeningEmpty') : title),
          h('div', { className: 'dli-listen-artist' }, artist),
          h('div', { className: 'dli-listen-track' },
            h('div', { className: 'dli-listen-fill', style: { width: `${(ratio * 100).toFixed(2)}%` } })),
          h('div', { className: 'dli-listen-clock' },
            `${formatListeningClock(clock.position)} / ${formatListeningClock(clock.duration)}`),
        ),
        h('div', { className: 'dli-listen-actions' },
          h('button', { type: 'button', className: 'dli-listen-button', onClick: () => { sendMusicCommand('prev') } },
            t('listeningPrev')),
          h('button', {
            type: 'button',
            className: 'dli-listen-button',
            onClick: () => { sendMusicCommand(playing ? 'pause' : 'play') },
          }, playing ? t('listeningPause') : t('listeningPlay')),
          h('button', { type: 'button', className: 'dli-listen-button', onClick: () => { sendMusicCommand('next') } },
            t('listeningNext')),
          // The Desktop application owns the transition and opens the mode in it, so
          // a button that could leave that state has no job there. A Web build has no
          // bridge and keeps the button as its only way in.
          desktopFullscreenControl() === undefined
            ? h('button', { type: 'button', className: 'dli-listen-button', onClick: toggleListeningFullscreen },
              fullscreen ? t('listeningExitFullscreen') : t('listeningFullscreen'))
            : null,
        ),
        h('div', { className: 'dli-listen-hint' }, t('listeningHint')),
      )
    }

    /** The shell.overlay entry: the stage, mounted only while the mode is open. */
    function ListeningOverlay(props) {
      const [open, setOpen] = React.useState(listeningIsOpen())
      React.useEffect(() => subscribeListening(() => { setOpen(listeningIsOpen()) }), [])
      if (!open) return null
      return h(ListeningStage, { t: props.t })
    }

    // ---- plugin -------------------------------------------------------------

    const plugin = {
      name: 'little-icon-client',
      inject: ['slots', 'locale', 'configForms'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'little-icon: dictionaries')
        ctx.effect(() => {
          injectStyles()
          return () => {}
        }, 'little-icon: stylesheet')
        // The tab type names itself when it is opened, outside any render, so the
        // definition needs its own binding of this namespace.
        const t = ctx.locale.bind(NS)

        // The pet sleeps only when nobody is doing anything, and the Host sees
        // agents and jobs rather than input, so the page reports its own use.
        // Throttled: the Host only needs to know activity happened recently.
        let lastPing = 0
        /**
         * The working directory of the Session the main view holds: the folder
         * the pet pins in the middle of its quick access panel, and one only this
         * half can name.
         * @returns the absolute directory, or '' when no Session is held there.
         */
        const mainViewCwd = () => {
          const listed = ctx.get('sessions')?.list?.getSnapshot()?.byId
          const current = Object.values(listed ?? {})
            .find(row => (row.retainedBy?.mainView ?? 0) > 0)
          return current?.cwd ?? ''
        }
        /** Last directory this page reported, so an unchanged one costs no request. */
        let reportedCwd = ''
        /**
         * Tell the Host which folder the main view shows, once it changed. The
         * Host stores it and the pet draws it; neither of them can see the page.
         */
        const reportCwd = () => {
          const cwd = mainViewCwd()
          if (cwd === reportedCwd) return
          reportedCwd = cwd
          void fetch(`${ACTIVITY_PATH}?cwd=${encodeURIComponent(cwd)}`, { method: 'POST' })
            .catch((error) => {
              console.warn('little-icon: the Host could not be told the working directory', error)
            })
        }
        const ping = () => {
          // Before the throttle: switching Session is a click, and the pet's
          // middle tile must follow it even when the last ping was a moment ago.
          reportCwd()
          const now = Date.now()
          if (now - lastPing < ACTIVITY_PING_MS) return
          lastPing = now
          void fetch(ACTIVITY_PATH, { method: 'POST' }).catch(() => {})
        }
        const onVisibility = () => { if (document.visibilityState === 'visible') ping() }
        for (const name of ACTIVITY_EVENTS) window.addEventListener(name, ping, { passive: true, capture: true })
        document.addEventListener('visibilitychange', onVisibility)
        // A Session can also change without any input: a command opens one, a
        // chat link lands in another. The list tells this half, and the Host hears
        // it through the same report.
        const sessionList = ctx.get('sessions')?.list
        if (sessionList?.subscribe !== undefined) {
          ctx.effect(() => sessionList.subscribe(() => { reportCwd() }), 'little-icon: working directory')
        }
        ping()
        ctx.effect(() => () => {
          for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, ping, { capture: true })
          document.removeEventListener('visibilitychange', onVisibility)
        }, 'little-icon: activity reporting')

        // Where a menu entry opens is the person's choice rather than this plugin's:
        // Chat must land where a chat link lands, so it follows ui-chat's "Open chat
        // links in" preference instead of keeping a second copy of it.
        // That row belongs to ui-chat and `configForms.get` answers for any id, so a
        // deployment without ui-chat reads no value and keeps the in-app Browser tab.
        // Read at the click rather than mirrored: nothing renders from it.
        const linkForm = ctx.configForms.get(CHAT_NS)
        const wantsInApp = () => (linkForm.getSnapshot().value?.linkOpening ?? DEFAULT_LINK_OPENING) === 'sidebar'

        /**
         * Open one address where the person's link preference points: the in-app
         * Browser tab, or the system browser, which is where the Desktop shell sends
         * an HTTP(S) `window.open`. Both services are looked up instead of injected
         * because a Web profile may leave the Browser type disabled and a build
         * without the right Sidebar provides neither: this plugin must load and
         * render its settings card either way.
         * @param url - HTTP(S) address to open.
         */
        const openAddress = (url) => {
          const sidebar = ctx.get('sidebarRight')
          const inApp = wantsInApp() && sidebar !== undefined
            && ctx.get('sidebarRightTabs')?.get(BROWSER_TAB) !== undefined
          if (inApp) {
            sidebar.openTab(BROWSER_TAB, { params: { url } })
            return
          }
          // The preference asked for the in-app tab and this build has none. Handing
          // the address to the system browser is what ui-chat's own fallback does;
          // saying so keeps the fallback from looking like a click that went nowhere.
          if (wantsInApp()) {
            console.warn('little-icon: this DSH build has no in-app Browser tab to open %s in', url)
          }
          window.open(url, '_blank', 'noopener,noreferrer')
        }

        /**
         * Carry out one menu command the pet reported. The pet window belongs to
         * another process, so the page is what acts on a choice made there. The
         * volume is not one of them: it is this machine's own preference, so the
         * Host writes it without a page listening.
         * @param payload - the frame's `{ command }`.
         */
        const runMenuCommand = {
          chat: () => {
            openAddress(CHAT_URL)
          },
          git: () => {
            // Nothing shipped is needed here: the page type is this plugin's own,
            // so the only thing that can be missing is the right Sidebar itself.
            const sidebar = ctx.get('sidebarRight')
            if (sidebar === undefined || ctx.get('sidebarRightTabs')?.get(GIT_KIND) === undefined) {
              console.warn('little-icon: this DSH build has no right Sidebar to open the Git page in')
              return
            }
            sidebar.openTab(GIT_KIND)
          },
          favorites: () => {
            // The library is edited in this plugin's own Sidebar page, not in a
            // Browser tab: that tab is a guest in another storage partition, and the
            // Desktop cancels every request it makes to this Host. A page of this
            // plugin's own is rendered in the application window and keeps the
            // connection its read and save need.
            const sidebar = ctx.get('sidebarRight')
            if (sidebar === undefined || ctx.get('sidebarRightTabs')?.get(FAVORITES_KIND) === undefined) {
              console.warn('little-icon: this DSH build has no right Sidebar to open the site list in')
              return
            }
            sidebar.openTab(FAVORITES_KIND)
          },
          settings: () => {
            // This card lives on the Plugins page, which belongs to the plugin
            // manager: reaching it is cross-plugin navigation through the service
            // that page provides, not a route of this plugin's own. A build without
            // that panel provides no such service, so it is looked up rather than
            // injected - the reason the Sidebar entries above do the same.
            const navigation = ctx.get('pluginNavigation')
            if (navigation === undefined) {
              console.warn('little-icon: this DSH build has no Plugins page to show the settings card on')
              return
            }
            navigation.openBundle(PACKAGE_NAME)
          },
          'listening-mode': () => {
            // The mode is this page's own surface, so the entry only opens it: the
            // pet has already brought DSH forward, and the page draws the rest.
            setListeningOpen(true)
          },
          aquarium: () => {
            // The glass aquarium belongs to another plugin and is opened through
            // the service that plugin provides, the same way the settings card
            // reaches the Plugins page: the pet's menu only names the game, and a
            // profile without that plugin says so instead of failing at the click.
            const aquarium = ctx.get('aquarium3d')
            if (aquarium === undefined) {
              console.warn('little-icon: the aquarium plugin is not installed, so there is no tank to open')
              return
            }
            aquarium.open()
          },
          'fish-tank': () => {
            // The pixel fish tank is another plugin's overlay, reached through
            // the service that plugin provides, the same way the glass aquarium
            // is: a profile without it says so instead of failing at the click.
            const tank = ctx.get('fishTank')
            if (tank === undefined) {
              console.warn('little-icon: the fish-tank plugin is not installed, so no tank opens')
              return
            }
            tank.open()
          },
          'temp-space': () => {
            // The temp space is the same shape as the aquarium: another plugin's
            // panel, opened through the service it provides, so a profile without
            // that plugin says so instead of failing at the click.
            const space = ctx.get('tempSpace')
            if (space === undefined) {
              console.warn('little-icon: the temp-space plugin is not installed, so no canvas opens')
              return
            }
            space.open()
          },
        }

        // The Host holds this stream open and relays the pet's menu commands on it.
        const commands = new EventSource(COMMANDS_PATH)
        commands.onmessage = (event) => {
          let payload
          try {
            payload = JSON.parse(event.data)
          } catch {
            return
          }
          // The frame is read, not trusted: a property of Object.prototype is not
          // one of this plugin's entries.
          const run = Object.hasOwn(runMenuCommand, payload.command) ? runMenuCommand[payload.command] : undefined
          if (run === undefined) {
            console.warn('little-icon: unknown menu command "%s"', String(payload.command))
            return
          }
          try {
            run(payload)
          } catch (error) {
            console.warn('little-icon: menu command "%s" failed', String(payload.command), error)
          }
        }
        ctx.effect(() => () => { commands.close() }, 'little-icon: menu commands')

        // The Git page, in the two stages the right Sidebar's registry defines: the
        // type, then its body under the type's own id. The registry waits for the
        // service, so a build with the Sidebar present gets both whenever the
        // Sidebar's own plugin happens to load, and a build without one simply
        // never runs this — the settings card above still loads there.
        ctx.inject(['sidebarRightTabs', 'slots'], (scope) => {
          scope.effect(() => scope.sidebarRightTabs.register({
            id: GIT_TYPE_ID,
            kind: GIT_KIND,
            title: () => t('gitTab'),
          }), 'little-icon: git tab type')
          scope.effect(() => scope.slots.inject('sidebar.right.pane.tab', () => scope.slots.register({
            name: 'sidebar.right.pane.tab',
            key: GIT_TYPE_ID,
            locale: NS,
            // The component reaches no service itself: these callbacks read the
            // repository, compare or fast-forward its upstream, restore a
            // selection, read one detail, or put a message in the conversation;
            // all are bound to the Session this tab belongs to.
            inject: (sessionId) => ({
              load: async (cwd, signal) => {
                const response = await fetch(`${GIT_PATH}?cwd=${encodeURIComponent(cwd)}`, { signal })
                if (!response.ok) throw new Error(`little-icon: the Git route answered ${response.status}`)
                return response.json()
              },
              /**
               * Read one page of the listing's own history.
               *
               * The page is asked for by the directory rather than by the root
               * the listing named, so the Host resolves the repository exactly as
               * it did for the listing: a workspace that moved since then is
               * answered about the repository that is there now.
               * @param cwd - the Session's working directory.
               * @param skip - how many commits the column already shows.
               * @param author - one identity from the listing's author list, or
               *   empty for every author.
               * @param signal - aborts the read when the page moves on.
               * @returns the Host's page: the commits, and whether more follow.
               */
              loadCommits: async (cwd, skip, author, signal) => {
                const query = `cwd=${encodeURIComponent(cwd)}&skip=${skip}&author=${encodeURIComponent(author)}`
                const response = await fetch(`${GIT_COMMITS_PATH}?${query}`, { signal })
                if (!response.ok) throw new Error(`little-icon: the Git commits route answered ${response.status}`)
                return response.json()
              },
              /**
               * Refresh and compare the branch's configured upstream.
               * @param root - repository root from the local listing.
               * @param signal - aborts the page's wait when it closes or refreshes.
               * @returns ahead/behind status, or why no status is available.
               */
              loadRemote: async (root, signal) => {
                const response = await fetch(`${GIT_REMOTE_PATH}?root=${encodeURIComponent(root)}`, {
                  method: 'POST', signal,
                })
                if (!response.ok) throw new Error(`little-icon: the Git remote route answered ${response.status}`)
                return response.json()
              },
              /**
               * Fast-forward the Session's repository from its configured upstream.
               * @param cwd - the Session's working directory.
               * @param signal - aborts the page's wait when it closes or changes repository.
               * @returns the refreshed listing plus whether HEAD moved.
               */
              pull: async (cwd, signal) => {
                const response = await fetch(`${GIT_PULL_PATH}?cwd=${encodeURIComponent(cwd)}`, {
                  method: 'POST', signal,
                })
                if (!response.ok) throw new Error(`little-icon: the Git pull route answered ${response.status}`)
                return response.json()
              },
              /**
               * Restore the selected changes.
               *
               * The paths travel in the body rather than the query: a selection is
               * a list, and a changed path may hold any punctuation, so neither a
               * query parameter nor one joined value would name them. The Host
               * reads each path's status again before touching it, and answers with
               * the refreshed listing.
               * @param root - the repository root from the listing.
               * @param entries - the selected changes, each `{ path }` plus `from`
               *   on a rename.
               * @param signal - aborts the page's wait when it closes or changes
               *   repository.
               * @returns the Host's answer: the refreshed listing, the paths it
               *   discarded, and the ones that had no change left.
               */
              discard: async (root, entries, signal) => {
                const response = await fetch(GIT_DISCARD_PATH, {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ root, paths: entries }),
                  signal,
                })
                if (!response.ok) throw new Error(`little-icon: the Git discard route answered ${response.status}`)
                return response.json()
              },
              /**
               * Read one changed file's diff.
               *
               * The repository root travels rather than the Session's directory:
               * the path the listing gave is relative to the root, so Git has to
               * resolve it from there. Which comparison shows the change is the
               * Host's decision — it looks the path's status up itself.
               * @param root - the repository root from the listing.
               * @param path - the changed path, relative to the root.
               * @param signal - aborts the read when the page moves on.
               * @returns the Host's diff answer.
               */
              loadDiff: async (root, path, signal) => {
                const query = `root=${encodeURIComponent(root)}&path=${encodeURIComponent(path)}`
                const response = await fetch(`${GIT_DIFF_PATH}?${query}`, { signal })
                if (!response.ok) throw new Error(`little-icon: the Git diff route answered ${response.status}`)
                return response.json()
              },
              /**
               * Read the files one commit touched.
               *
               * The Host asks Git for the commit's parents itself, so this only
               * names the repository and the hash the history column showed.
               * @param root - the repository root from the listing.
               * @param hash - the commit's full hash, as the listing reported it.
               * @param signal - aborts the read when the page moves on.
               * @returns the Host's answer: one entry per changed path.
               */
              loadCommit: async (root, hash, signal) => {
                const query = `root=${encodeURIComponent(root)}&hash=${encodeURIComponent(hash)}`
                const response = await fetch(`${GIT_COMMIT_PATH}?${query}`, { signal })
                if (!response.ok) throw new Error(`little-icon: the Git commit route answered ${response.status}`)
                return response.json()
              },
              /**
               * Send one user message into this Session.
               *
               * `ctx.conversation.send` is the composer's own admission — the text
               * becomes an ordinary user turn in the session log, which is what
               * makes the agent read it as an instruction and act on it with its
               * own tools. The Session's scope is borrowed rather than opened: a
               * Session nobody holds has no conversation to put anything in.
               * @param text - the message to send, verbatim.
               * @returns `{ ok: true }`, or `{ ok: false }` with `no-channel` when
               *   this Session has no live conversation and `failed` with the
               *   admission's own message.
               */
              sendPrompt: async (text) => {
                const conversation = ctx.get('sessions')?.scope(sessionId)?.get('conversation')
                if (conversation === undefined) return { ok: false, reason: 'no-channel' }
                try {
                  await conversation.send(text)
                  return { ok: true }
                } catch (error) {
                  return {
                    ok: false,
                    reason: 'failed',
                    message: error instanceof Error ? error.message : String(error),
                  }
                }
              },
            }),
          }, GitPanel)), 'little-icon: git tab body')
        })

        // The website library, as a page type of this plugin's own: the profile's
        // card editor lives on the Plugins page, while the library wants the Sidebar
        // because that is where a page can be wide, searchable, and still same-origin.
        ctx.inject(['sidebarRightTabs', 'slots'], (scope) => {
          scope.effect(() => scope.sidebarRightTabs.register({
            id: FAVORITES_TYPE_ID,
            kind: FAVORITES_KIND,
            title: () => t('favoritesTab'),
          }), 'little-icon: favorites tab type')
          scope.effect(() => scope.slots.inject('sidebar.right.pane.tab', () => scope.slots.register({
            name: 'sidebar.right.pane.tab',
            key: FAVORITES_TYPE_ID,
            locale: NS,
            // The panel reaches no service itself: these two callbacks are its whole
            // Host face, and both run in this window, which is what makes them
            // authenticated where a Browser tab's request would be refused.
            inject: () => ({
              /**
               * Read the library as the Host holds it.
               * @param signal - aborts the read when the page moves on.
               * @returns the Host's answer: `{ ok, revision, bookmarks }`.
               */
              load: async (signal) => {
                const response = await fetch(FAVORITES_DATA_PATH, { signal })
                if (!response.ok) throw new Error(`little-icon: the site list route answered ${response.status}`)
                return response.json()
              },
              /**
               * Save one whole list back.
               * @param revision - the revision the list was read from, so a stale
               *   page cannot undo an edit made since.
               * @param bookmarks - every entry the page shows, in its order.
               * @returns the Host's answer: `{ ok }`, or a refusal with its reason.
               */
              save: async (revision, bookmarks) => {
                const response = await fetch(FAVORITES_SAVE_PATH, {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ revision, bookmarks }),
                })
                if (!response.ok) throw new Error(`little-icon: the site list save route answered ${response.status}`)
                return response.json()
              },
            }),
          }, FavoritesPanel)), 'little-icon: favorites tab body')
        })

        // The Host document stays the single owner of every value; this half
        // mirrors the accepted section into a snapshot the card renders.
        const form = ctx.configForms.get(NS)
        const store = createSnapshotStore({ ...form.getSnapshot(), save: 'idle' })
        const publish = (patch) => { store.set({ ...store.getSnapshot(), ...patch }) }
        ctx.effect(() => form.subscribe(() => { publish(form.getSnapshot()) }), 'little-icon: settings snapshot')

        let pending = {}
        let timer
        const flush = () => {
          const patch = pending
          pending = {}
          const ops = Object.entries(patch).map(([field, value]) => ({ op: 'set', path: [field], value }))
          if (ops.length === 0) return
          void form.mutate(ops, form.getSnapshot().revision).then(
            (accepted) => { publish({ save: accepted ? 'saved' : 'failed' }) },
            () => { publish({ save: 'failed' }) },
          )
        }

        /**
         * Queue field writes; a slider drag is merged into one write.
         * @param patch - field values to write.
         * @param immediate - write at once (switches, selects) or after the drag settles.
         */
        const write = (patch, immediate) => {
          pending = { ...pending, ...patch }
          publish({ save: 'idle' })
          if (timer !== undefined) clearTimeout(timer)
          if (immediate) flush()
          else timer = setTimeout(flush, WRITE_DELAY_MS)
        }

        ctx.effect(() => () => { if (timer !== undefined) clearTimeout(timer) }, 'little-icon: pending writes')

        // A right-click on a blank spot of the page opens the pet's own menu at the
        // pointer. The menu belongs to the pet process, so the page only reports
        // that a right-click happened; whatever already answered the event keeps
        // it. This listener runs after the page's own handlers, so a menu of DSH's
        // own has cancelled the event by now, and a text field or a selection is
        // left to the native menu the Desktop shell builds for them.
        const onContextMenu = (event) => {
          if (event.defaultPrevented) return
          if (form.getSnapshot().value?.pageMenu === false) return
          if (isEditableTarget(event.target) || hasTextSelection()) return
          event.preventDefault()
          // A menu of DSH's own that is still open is not left standing beside the
          // pet's: the event it would have closed on is cancelled here.
          ctx.get('contextMenus')?.close()
          void fetch(MENU_PATH, { method: 'POST' }).catch((error) => {
            console.warn('little-icon: the pet could not be asked for its menu', error)
          })
        }
        document.addEventListener('contextmenu', onContextMenu)
        ctx.effect(() => () => { document.removeEventListener('contextmenu', onContextMenu) }, 'little-icon: page menu')

        /**
         * Ask for a folder, through the same picker the workspace panel opens.
         * @returns the chosen directory, or null when it was cancelled or this build
         *   has no picker.
         */
        const pickDirectory = async () => {
          const workspace = ctx.get('uiWorkspace')
          if (workspace === undefined) {
            console.warn('little-icon: this DSH build has no directory picker to choose a screenshot folder with')
            return null
          }
          try {
            return await workspace.pickDirectory()
          } catch (error) {
            console.warn('little-icon: choosing a screenshot folder failed', error)
            return null
          }
        }

        ctx.effect(() => ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          key: PACKAGE_NAME,
          locale: NS,
          inject: () => ({ hooks: { petSettings: store }, write, pickDirectory }),
        }, PetSettings)), 'little-icon: pet settings card')

        // The listening mode covers this window, not the desktop: the pet's menu
        // opens it through a command, and everything it shows is drawn here.
        ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'little-icon-listening',
          order: 330,
          locale: NS,
        }, ListeningOverlay)), 'little-icon: listening overlay')
      },
    }

    module.exports = plugin
    return module.exports
  },
})
