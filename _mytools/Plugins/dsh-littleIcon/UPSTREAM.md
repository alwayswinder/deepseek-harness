# 本副本动过的上游文件

这个工作副本按约定不改上游（见仓库根 `AGENTS.local.md`），只有下面这几处例外，**记录在此以便合并上游后恢复**。

原因：插件的**对话**菜单项把 chat.deepseek.com 开在 DSH 自己的右侧 Browser 标签里，而那个内嵌浏览器原来的分区是进程级的——Cookie 与 localStorage 随 DSH 退出消失，所以每次重启都要重新登录一次 chat。分区归 `apps/desktop` 管，插件碰不到：宿主半边跑在 `ELECTRON_RUN_AS_NODE` 子进程里没有 Electron API，浏览器半边是 sandbox + contextIsolation，而 `platform-view.ts` 那条注入账号 Cookie 的路只认 `platform.deepseek.com` 的 `/usage` 与 `/top_up`。所以只能在上游把分区改成持久的。

## 改动清单

| 文件 | 恢复内容 |
| --- | --- |
| `apps/desktop/src/browser-guests.ts` | 把上游的 `` `dsh-sidebar-browser-${randomUUID()}` ``（每次进程随机、非持久）换成常量 `SHARED_PARTITION = 'persist:dsh-sidebar-browser-shared'`：`acquire()` 里的 `partitions` Map 换成 `configured` 布尔（同一 Session 只配置一次策略），类、`acquire`、`release` 的 JSDoc 改成「共享持久分区」的说法。工作区标识仍由客户端传入并校验（空、超长、非字符串照样报错），但**不再参与存储选择**——这是 2026-10-21 按用户要求从「按工作区各一个分区」改成「全局共用一个」的结果 |
| `apps/desktop/tests/browser-guests.spec.ts` | 新增文件，4 条断言：分区名固定为共享分区、跨工作区共用且只配置一次、重启后同名、非法工作区仍报错 |
| `packages/client/ui-sidebar-browser/README.md`、`README.zh.md`、`README.i18n.yaml` | Known Limitations 里那句「每个工作区一个持久分区 / 未归组 Session 单独隔离」改成「所有工作区共用一个持久分区 / 存储账号是应用而不是项目」，两侧改完用 `pnpm exec tsx scripts/verify-translation-pairing.ts --write packages/client/ui-sidebar-browser/README.md` 重新记录摘要 |
| `packages/client/ui-sidebar-browser/src/types.ts` | `DesktopBrowserReservation` 的 JSDoc 改成「所有 Sidebar 浏览器的存储」；`acquire` 的 `@param workspace` 说明它不再选择分区 |
| `apps/desktop/src/main.ts` | 新增常量 `LITTLE_ICON_SHOW_WINDOW_MESSAGE = 0x8001`；`createMainWindow` 里（仅 win32）`window.hookWindowMessage(该消息, () => window.show())`。根因：点 X 时 `window.hide()` 让 Electron 节流渲染并保持页面 `visibilityState=hidden`；桌宠用外部 `ShowWindow(SW_RESTORE)` 恢复，Electron 只同步了 OS 层与 `isVisible()`，页面仍在 hidden、画面冻结。桌宠恢复后 `PostMessage` 该消息，主进程补一次 `show()`（对已可见窗口无害）把 `visibilityState` 翻回 visible。实测（Electron 44）：外部 SW_RESTORE / SW_MINIMIZE→SW_RESTORE / WM_SYSCOMMAND SC_RESTORE / SetForegroundWindow 都无法让 `document.visibilityState` 离开 hidden、定时器停在 1Hz；只有 `win.show()` 触发 `EVENT_SHOW` 后满速恢复；`hookWindowMessage` 能收到外部 PostMessage |
| `.gitignore` | 加三行本副本自己的忽略项：`.pnpm-store/` 之后加 `.pnpm-tools/`，末尾加 `_mytools/build/dsh-web*.log`（启动脚本写的日志，不该进 git）与 `.workbuddy/`（WorkBuddy 写在仓库根的记忆目录） |
| `apps/desktop/src/ipc.ts` | 新增通道 `windowSetFullscreen: 'dsh-desktop:window-set-fullscreen'`、接口 `DesktopWindowApi`（`setFullscreen(fullscreen: boolean): Promise<boolean>`），并在 `DshDesktopProductApi` 上加 `readonly window: DesktopWindowApi` |
| `apps/desktop/src/main.ts` | 新增 `ipcMain.handle(DESKTOP_IPC.windowSetFullscreen)`：`assertProductSender(event)` 校验后 `owner.setFullScreen(fullscreen)`，返回 `owner.isFullScreen()`；参数不是布尔就抛错 |
| `apps/desktop/src/preload-app.ts` | `createProductApi()` 里加 `window: { setFullscreen: (...) => ipcRenderer.invoke(DESKTOP_IPC.windowSetFullscreen, fullscreen) }` |
| `apps/desktop/tests/preload-app.spec.ts` | 新增 1 条断言：`dshDesktop.window.setFullscreen(true)` 恰好以 `windowSetFullscreen, true` 调一次 IPC，并回传主进程的答案 |
| `apps/desktop/README.md`、`apps/desktop/README.zh.md` | preload 暴露面那一段补一句 `dshDesktop.window.setFullscreen(boolean)` 的用途；改完用 `pnpm exec tsx scripts/verify-translation-pairing.ts --write apps/desktop/README.md` 重新记录摘要 |
| ~~`packages/computer-use/cua-windows/native/entry/ShellBroker.cs`~~ | **2026-12-14 随上游退休，不再需要**：上游 0.3.0 删掉 `ShellBroker`，改用新增的 `ShellLaunch.cs`（`ShellExecuteExW`）启动应用，不再经过 COM 激活，本补丁针对的根因（`ShellWindows` 的 LocalServer 激活返回 `0x80070005`）不复存在。合并到 0.3.0 时直接 `git rm` 该文件、采用上游 `ShellLaunch.cs`；如果日后上游又改回 COM 方案，再按下面这行恢复 |
| ~~`packages/computer-use/cua-windows/native/entry/WindowCapture.cs`~~ | **2026-12-30 随上游退休，不再需要**：上游 0.4.1-alpha.1 以 `frame.ContentSize` 记录捕获内容 bounds，编码前 `encoder.BitmapTransform.Bounds = capture.Bounds`，回报裁剪后的 `pixelWidth/pixelHeight`（提交 d941089c0ca、aa02bed3826、f86461f7e6a），README 写明 PNG 排除不可见缩放边框的填充且回报尺寸与 PNG 一致；合并时直接采用上游 `WindowCapture.cs`。旧做法：截图的尺寸基准从 WGC 的 `item.Size` 改成 DWM geometry：`item.Size` 比 `DWMWA_EXTENDED_FRAME_BOUNDS` 大 16x8（125% 缩放下的边框环），`frame.ContentSize` 才等于 DWM bounds。`:84` 改成与 `geometry.Pixels` 比较；编码前若 surface 比 geometry 大，用 `encoder.BitmapTransform.Bounds` 裁掉多出的边框环，`pixelWidth/pixelHeight` 回报裁剪后的尺寸 |
| `packages/deliverables/workspace-changes/src/git.ts` | 新增 `headCommit()`（`git rev-parse --verify --quiet HEAD`）与 `unpushedCommits()`（`git rev-list --count @{upstream}..HEAD`）；无首次提交、无 upstream、分离 HEAD 三种情况都返回 `null`，只按退出码判断、不抛错 |
| `packages/deliverables/workspace-changes/src/recorder.ts` | `Baseline` 记下轮首 HEAD；`start()` 里轮首快照与 `headCommit()` 并行（两者都不写 HEAD/index）；`record()` 在文件列表为空时读 HEAD 是否移动，移动则把未推送提交数写进摘要的 `unpushed`，并把「空列表 + 有未推送」也算作要发布的事件；读取失败只 warn，不影响本轮改动列表 |
| `packages/deliverables/workspace-changes/src/types.ts` | `WorkspaceChangesSummary` 加可选 `unpushed?: number` |
| `packages/client/ui-deliverables/src/changes.ts` | `ChangesSummary` 的 `Pick` 加 `unpushed`；`isChangesSummary` 接受可选正整数 |
| `packages/client/ui-deliverables/src/present-open.ts` | 摘要路由的 `Response.json` 补发 `unpushed`（可选字段，未推送时才出现）；漏了它客户端永远收不到该计数 |
| `packages/extensions/cordis-host-runner/src/api-catalog.ts` | 生成物（`pnpm run gen-cordis-api`）：`WorkspaceChangesSummary` 的声明补上 `unpushed?: number`。0.4.0-alpha.1 起生成物从 `tool-cordis` 迁到这里 |
| `packages/client/ui-deliverables/src/client/ChangedFiles.tsx`、`ChangedFiles.module.css` | 有未推送数时在卡片底部加一行提示；文件列表为空时整张卡片就是这一行 |
| `packages/client/ui-deliverables/src/client/Deliverables.tsx` | 卡片渲染条件从 `files.length > 0` 放宽为 `files.length > 0 \|\| unpushed !== undefined` |
| `packages/client/ui-deliverables/src/client/locales.ts` | 加 `changes.unpushed` 键（8 种语言） |
| `packages/deliverables/workspace-changes/README.md`、`README.zh.md`、`README.i18n.yaml`、`packages/client/ui-deliverables/README.md`、`README.zh.md`、`README.i18n.yaml` | 摘要段与正文段落补「未推送提交」的说明；改完用 `pnpm exec tsx scripts/verify-translation-pairing.ts --write packages/deliverables/workspace-changes/README.md packages/client/ui-deliverables/README.md` 重新记录摘要 |
| `docs/subsystems/deliverables.md`、`deliverables.zh.md` | `WorkspaceChangesSummary` 的 `ts type-equiv` 代码块补 `unpushed` |
| `packages/deliverables/workspace-changes/tests/git.spec.ts`、`tests/plugin.spec.ts`、`packages/client/ui-deliverables/tests/deliverables.client.spec.tsx`、`tests/changes-open.host.spec.ts` | 新增断言：HEAD 与 upstream 的读取、只提交轮次的摘要、读取失败的降级、卡片的两种形态、摘要校验、摘要路由返回 `unpushed`。2026-12-07 合并上游后同步版 `ctx.sessions.create` 与 `SessionStore.create` 已被移除，测试里建会话改用测试工具包的 `await createLiveSession(ctx, { id: brandString<SessionId>('…'), meta: { cwd } })` |
| `apps/web/package.json` | `build` 脚本改为 `node --import ./scripts/windows-build-temp.mjs ./node_modules/vite/bin/vite.js build`，`watch`、`build:preview` 改走 `pnpm run build`：Windows 下 esbuild 的临时文件落在仓库 `.cache/tmp`，不再被 `%TEMP%` 的安全代理拒绝删除 |
| `apps/web/scripts/windows-build-temp.mjs` | 新增文件：win32 上创建 `.cache/tmp` 并把 `TEMP`/`TMP` 指过去，只影响构建进程及其子进程；根因是这台机器拒绝 `%TEMP%` 下 esbuild 临时文件的删除（`remove ...: Access is denied`） |
| `docs/development.md`、`development.zh.md`、`development.i18n.yaml` | 构建命令一节补一句「Windows 上 Web 构建把 esbuild 临时文件放在 `.cache/tmp`」；两侧改完用 `pnpm exec tsx scripts/verify-translation-pairing.ts --write docs/development.md` 重新记录摘要 |
| `packages/client/ui-workspace/src/client/tree.ts` | `SessionNode` 加可选 `workspace`（单列表行标题下的工作区名）；`deriveFlat` 加第 5 个参数 `workspaces` 并用同文件已有的 `workspaceLabels()` 填充，工作区名与目录名都为空时不写字段。恢复：删字段与参数，`.map` 回到 `sessionNode(...)` |
| `packages/client/ui-workspace/src/client/rows/WorkspaceBrowser.tsx` | `FlatList` 的 `Pick<SessionTreeProps, …>` 加 `'workspaces'`，`deriveFlat` 调用补该参数；`<FlatList>` 调用处加 `workspaces={orderedWorkspaces}` |
| `packages/client/ui-workspace/src/client/rows/Rows.tsx` | 标题与副标题包进 `.sessionText`；`row.workspace` 有值时加 `css.withWorkspace` 并在标题下渲染 `<span className={css.workspace}>`；`SessionNodeItem` 与模块 JSDoc 补两行说明 |
| `packages/client/ui-workspace/src/client/rows/Rows.module.css` | 新增 `.sessionRow.withWorkspace`（44px）、`.sessionText`（承接原 `.sessionRow .title` 的 `flex: 1` 与左右外边距）、`.sessionRow .title`（改 `flex: none; margin: 0`）、`.workspace`（12px/16px、tertiary）、`.sessionRow.withWorkspace .rowResting`（顶部对齐标题行）；`.sessionRow.archived .workspace` 跟随归档灰 |
| `packages/client/ui-workspace/tests/tree.client.spec.ts`、`rows.client.spec.tsx`、`workspace-browser.client.spec.tsx`、`browser-styles.client.spec.ts` | `deriveFlat` 调用补 `noWorkspaces` 并新增工作区名/目录回退用例；`rows.client.spec.tsx` 的行内导航多一层 `parentElement`；`workspace-browser.client.spec.tsx` 两处「平铺后分组标题不存在」改成「行内出现工作区名」；`browser-styles.client.spec.ts` 的行高与标题外边距契约 |
| `packages/client/ui-workspace/README.md`、`README.zh.md`、`README.i18n.yaml` | 单列表行标题下方标注工作区名、单列表行高 44px；改完用 `pnpm exec tsx scripts/verify-translation-pairing.ts --write packages/client/ui-workspace/README.md` 重新记录摘要 |
| `packages/client/ui-workspace/src/client/stores.ts` | `WorkspaceViewState` 加可选 `flatHiddenSessionIds`（单列表隐藏集合，与 `archivedFilter` 一样缺省即无）；actions 加 `setFlatHidden`、`retainFlatHidden`（只保留账号仍知道的 id）、`clearFlatHidden`。持久化键仍是 `dsh.workspace.view.v5`，旧快照缺该字段按空集读 |
| `packages/client/ui-workspace/src/client/tree.ts` | `deriveFlat` 加第 6 个参数 `hiddenSessionIds: ReadonlySet<string>`，成员过滤时排除；被隐藏的会话在 `sessionIds` 里保留原位置，恢复后回到原位。恢复：删参数与该过滤条件 |
| `packages/client/ui-workspace/src/client/rows/WorkspaceBrowser.tsx` | 读 `flatHiddenSessionIds` 生成 Set 与计数（`flatHiddenCount`），账号基线就绪后 `retainFlatHidden` 清理失效 id；`ViewOptionsMenu` 在有隐藏项时多一组「恢复单列表中隐藏的 {n} 个会话」；`EmptySessions` 在单列表被隐藏清空时提示数量并提供「全部显示」；`FlatList` 把 Set/计数/恢复回调传下去 |
| `packages/client/ui-workspace/src/client/session-actions/context-menus.tsx` | 新增 `session.flat-hide` 菜单项（order 400，ID `session.flat-hide/toggle`）：单列表模式下对未归档行显示「在单列表中隐藏」，其余模式下仅对已隐藏行显示「在单列表中显示」；已归档行不提供。actions 参数加 `flatList: { view, setHidden }` |
| `packages/client/ui-workspace/src/client/index.ts` | `contextMenu.icon` 注册 `workspace.hideInFlatList`（eye-off）与 `workspace.showInFlatList`（eye）；`registerSessionMenus` 调用补 `flatList: { view: viewInstance, setHidden }` |
| `packages/client/ui-workspace/src/client/locales.ts` | 8 种语言各加 5 个键：`menu.hideInFlatList`、`menu.showInFlatList`、`viewOptions.showFlatHidden`、`empty.flatHidden`、`empty.showFlatHidden` |
| `packages/client/ui-workspace/tests/tree.client.spec.ts`、`session-menu-actions.client.spec.ts`、`workspace-browser.client.spec.tsx` | `deriveFlat` 调用补 `noHidden`；新增隐藏行过滤与恢复原位、store 三个 action、菜单项按模式与归档态显隐、视图选项恢复、空态「全部显示」的用例 |
| `packages/client/ui-workspace/README.md`、`README.zh.md`、`README.i18n.yaml` | 归档段之后补「单列表隐藏」一段（只影响单列表、保留归属与状态、可搜索、视图选项可全恢复、偏好本地）；改完用 `pnpm exec tsx scripts/verify-translation-pairing.ts --write packages/client/ui-workspace/README.md` 重新记录摘要 |

核心就是这一段（合并后若被上游改回 `randomUUID`，把它换回来）：

```ts
const SHARED_PARTITION = 'persist:dsh-sidebar-browser-shared'

acquire(owner: WebContents, workspace: unknown): DesktopBrowserReservation {
  if (typeof workspace !== 'string' || workspace.length === 0 || workspace.length > 4096) {
    throw new Error('desktop browser: a workspace identity is required')
  }
  const partition = SHARED_PARTITION
  if (!this.configured) {
    this.configureSession(session.fromPartition(partition))
    this.configured = true
  }
  ...
}
```

上游还有两处描述的是旧行为，本副本没改（不属于允许改的范围），合并上游时留意别被它们带回去：`.agents/notes/implemented/feature/2026-09-20-desktop-browser-webview.zh.md` 的 Storage ownership 一节写的是「每个 CWD 一个随机非持久分区」，`apps/desktop/README.md` 里那句是「storage grouping」。

## 重建与确认

改的是 Electron 主进程，**只重启不生效**（`start-desktop.bat` 是 `--skip-build`）。只动了主进程时不必走 `build.bat` 的全量流程，重建这一个包就够：

```powershell
pnpm --filter @deepseek-ai/dsh-desktop run build
(Select-String apps\desktop\lib\main.js -Pattern 'persist:dsh-sidebar-browser-shared').Matches.Value   # 应出现
(Select-String apps\desktop\lib\main.js -Pattern 'dsh-sidebar-browser-\$\{randomUUID' -Quiet)          # 应消失
```

生效后新开的 guest 都落在 `Partitions\dsh-sidebar-browser-shared`，里面的 Cookie 由所有工作区共用；这个用户数据目录由 `start-desktop.bat` 用 `--user-data-dir` 指定，现在是 `$DSH_HOME\desktop\electron-user-data`——它以前在 `apps\desktop\.desktop-build\development\electron-user-data`，而 `pnpm run clean` 会删掉整棵 `.desktop-build`，所以上游这份持久分区虽然扛过了重启，却扛不过每次完整构建（表现就是「重新 build 后又要重新登录」）；把它挪出构建树的是工作副本自己的 `_mytools\build\migrate-desktop-user-data.bat`，不是上游改动。

旧的按工作区命名的 `Partitions\dsh-sidebar-browser-<32 位摘要>` 目录不再被读取，可以留着也可以删；它们不能合并进共享分区（Cookie 库是 Chromium 自己写的，跨 profile 拼接不可靠），所以切过去之后每个站点需要重新登录一次，之后就一直共享。

### main.ts + pet.ps1 的「外部恢复后补 show()」改动

`apps/desktop/src/main.ts` 与桌宠 `pet/pet.ps1` 一起改（配对改动，缺一不可）。桌宠侧同样是 `_mytools/Plugins/dsh-littleIcon/pet/pet.ps1`（不是上游文件，但同属这一处修复，记录在此一并说明）。

重建桌面包：

```powershell
pnpm --filter @deepseek-ai/dsh-desktop run build
(Select-String apps\desktop\lib\main.js -Pattern 'LITTLE_ICON_SHOW_WINDOW_MESSAGE').Matches.Value   # 应出现
(Select-String apps\desktop\lib\main.js -Pattern 'hookWindowMessage').Matches.Value                # 应出现
```

桌宠侧不用重建，改 `pet/pet.ps1` 后把设置里的**启用桌宠**关掉再打开（或重启 DSH）即可。

复现路径（验证改动是否生效）：点 DSH 右上角 X 隐藏到托盘 → 点桌宠恢复 → 页面应立即恢复响应（之前是恢复后卡住、画面冻结在隐藏前那一帧）。消息号 `0x8001` 在 main.ts 与 pet.ps1 两处各有一份，改一处必须同步另一处。

### 听歌模式的全屏请求（dshDesktop.window.setFullscreen）

听歌模式是页面浮层，Windows 上窗口那三个最小化/最大化/关闭按钮由 Electron 的 `titleBarOverlay` 画在页面之上，页面元素盖不住，只有窗口全屏时才消失。而模式是由桌宠右键菜单通过命令流打开的，不是用户手势，浏览器会因为缺少 user activation 拒绝 `document.documentElement.requestFullscreen()`。因此只能让主进程代劳：`dshDesktop.window.setFullscreen(true/false)`，由插件 `client.js` 在打开/关闭模式时调用。

重建桌面包（改的是主进程与 preload，必须重建并重启 DSH）：

```powershell
pnpm --filter @deepseek-ai/dsh-desktop run build
(Select-String apps\desktop\lib\main.js -Pattern 'dsh-desktop:window-set-fullscreen').Matches.Value   # 应出现
(Select-String apps\desktop\lib\main.js -Pattern 'setFullScreen\(fullscreen\)').Matches.Value         # 应出现
(Select-String apps\desktop\lib\preload-app.cjs -Pattern 'setFullscreen').Matches.Value               # 应出现
```

验证：桌宠右键 → 听歌 → 听歌模式；窗口应直接进入全屏（顶部菜单与右侧三个按钮都不在），按 Esc 退出模式后窗口回到原状。若只在浏览器里打开同一页面（Web 版），`dshDesktop` 不存在，代码退回 HTML 全屏，只由底部「全屏」按钮或双击触发。

## 这处改动做不到什么

- **不是自动登录。** DSH 手里的凭据属于 `platform.deepseek.com`，chat.deepseek.com 是另一套 Web 会话；做到的只是「登录一次，之后跨重启、跨工作区保留」。
- **共享是双向的。** 各工作区共用一个 Cookie 库，意味着在 A 项目里登录的站点在 B 项目里也带着同一份登录态（这正是用户要的效果，但它不再是隔离边界）。
- **如果登录仍然不保留**，说明 chat 把会话放在 `sessionStorage` 或按设备指纹绑定——那要换方案，例如把菜单项改成开一个新的 DSH 会话（用的是已登录的 DSH 账号，不碰网页登录）。

### CUA helper 的两处 Windows 补丁

启用内置自动电脑操作后，Windows 上的 helper（`packages/computer-use/cua-windows`）有两个上游 bug，不修就用不了；两处都只在原生 helper 里，TypeScript 侧没有改。2026-12-16 上游把 CUA 迁入 `packages/computer-use/`、退休 `@deepseek-ai/dsh-cua-bundle` 并改由内置 `ui-cua` 开关接管；`ShellBroker` 已随 0.3.0 删除。第二处截图补丁也在 2026-12-30 合并 0.4.1-alpha.1 时随上游自己的 capture 修复退休，现在两处都不需要本地补丁；下面保留旧记录备查。

第一处是启动阶段必然失败：`SharedRuntime.Connect` 连不上共享服务时会调用 `ShellBroker.Launch`，让 Explorer 起一个脱离 Host Job 的服务。它原来直接激活 `ShellWindows` 的 CLSID，而这类本地服务器在本机（高完整性、非交互式父进程）上返回 `0x80070005`。换成 `Shell.Application` 的 ProgID 走 `ShellExecute` 即可。

第二处是截图永远失败：helper 把 `frame.ContentSize` 与 `item.Size` 比较，但 WGC 的 item 尺寸包含窗口边框环，比 `DWMWA_EXTENDED_FRAME_BOUNDS` 大（实测 1507x1011 的窗口 `item.Size=1523x1019`）。改法见上表；诊断工具留在 `D:\AI\Tmp\2026-11-17\wgcprobe`（临时产物，不用保留）。

重建（改的是原生 exe，**不用重启 DSH**，provider 每次调用都会 spawn 新的 helper）：

```powershell
cd packages\computer-use\cua-windows
dotnet publish native\entry\CuaWindows.csproj -c Release -r win-x64 --self-contained true -o native\bin\win-x64 -p:EnableWindowsTargeting=true
```

publish 前先 `Get-Process dsh-cua-windows | Stop-Process -Force`，否则旧 helper 锁着 `dsh-cua-windows.dll`，MSB3026 重试十次后失败。

**2026-12-14，0.3.0 合并后必须清空 `native\bin\win-x64` 再 publish**：上游 PR #9525 `refactor(cua-windows): shrink native helper with .NET Framework` 把 helper 从 .NET 10 自包含改成 .NET Framework 4.8，产物从 300+ 个文件缩到约 40 个。但 `dotnet publish --output` **不会删掉旧目录里的 .NET 10 运行时与旧 `dsh-cua-windows.dll`**，新的 net48 主程序集是那个 797KB 的 exe；旧 dll 与旧 `.deps.json`/`.runtimeconfig.json` 留在同目录会让 helper 启动即以 `System.IO.FileLoadException` 退出（事件日志 Application 源 `.NET Runtime`），CUA 侧只表现为 `NATIVE_IO: Writing a helper request failed`。处理办法：

```powershell
Get-Process dsh-cua-windows -ErrorAction SilentlyContinue | Stop-Process -Force
Move-Item packages\computer-use\cua-windows\native\bin\win-x64 D:\AI\Tmp\cua-bin-backup   # 先挪走，别直接删
dotnet publish packages\computer-use\cua-windows\native\entry\CuaWindows.csproj --configuration Release --runtime win-x64 --self-contained true --output packages\computer-use\cua-windows\native\bin\win-x64 -p:EnableWindowsTargeting=true
```

publish 完 `native\bin\win-x64` 应该只有约 40 个文件、没有 `coreclr.dll` / `hostfxr.dll` / `dsh-cua-windows.dll`。直接手跑 `dsh-cua-windows.exe --shared-server --runtime-key probe --connect-timeout-ms 500` 报 `NATIVE_STARTUP: The helper executable changed before startup` 是**正常**的——`--runtime-key` 是 exe 内容的哈希，只有 DSH 自己算得出来；真正的验收是 CUA 的 `getCapabilities` 能返回。

另有一处**不是上游问题**、但同样决定 helper 能否工作：从工作区构建出来的 exe 会继承仓库根的 Low 完整性标签（DSH 的 Windows 沙箱打的），进程也就以 Low 运行，UIPI 让它读不了任何正常窗口。`_mytools\build\fix-cua-integrity.ps1` 给 `native\bin` 设显式 High 标签，`start-desktop.bat` 与 `start-dsh.bat` 每次启动都跑一遍（幂等）。换机器或重新 clone 后第一次构建 helper 之前，这个脚本要先跑过。

## DSH 大版本升级时的插件兼容处理（2026-12-14，0.2.3-alpha.4 → 0.3.0-rc.1）

DSH 拒绝加载声明要求与运行版本不符的插件：manifest 有 `engines.dsh` 时只按它判定，否则 `peerDependencies` 里每个 `@deepseek-ai/dsh` / `@deepseek-ai/dsh-*` 都必须满足运行版本（`peerDependenciesMeta.optional` 不豁免）。判定在 `packages/boot/app-boot/src/plugin-compatibility.ts`。`^0.2.x` 这种写法天然拒绝 0.3.0，所以每次跨大版本升级都要把 profile 里的插件过一遍。

本轮被拒并已处理：

| 插件 | 原版本 / 原声明 | 处理 |
| --- | --- | --- |
| `@deepseek-ai/dsh-feishu` | `0.2.3-alpha.3`，peer 精确到 `0.2.3-alpha.3` | 升到 `0.3.0-rc.1`（它的 peer 精确到 `0.3.0-rc.1`） |
| `ds-harness-remote` | `0.6.9`，所有 peer 上限 `<0.2.4-0` | 升到 `0.6.11`（peer 增加 `>=0.3.0-alpha.1`） |
| `dshmarket` | `1.86.1`，`dsh-settings` 上限 `^0.2.2-rc.1` | 升到 `1.88.1`（peer 增加 `^0.3.0-alpha.1`） |
| `dsh-ths-holdings` | peer `@deepseek-ai/dsh-credentials: ^0.2.0-rc.1` | 改成本仓库的 `^0.2.0-rc.1 \|\| ^0.3.0-alpha.1`，0.2 与 0.3 都能加载 |

`@deepseek-ai/dsh-feishu` 依赖的 `@larksuite/cli` 会换版本并需要跑 postinstall：profile 的 `pnpm-workspace.yaml` 里 `allowBuilds` 放行 `"@larksuite/cli": true` 后 `pnpm install` 才不报 `ERR_PNPM_IGNORED_BUILDS`。升级 registry 插件的命令（在 profile 目录里跑，会改它的 `package.json` 与锁文件）：

```powershell
cd $env:DSH_HOME\profiles\desktop
pnpm add "@deepseek-ai/dsh-feishu@0.3.0-rc.1" "ds-harness-remote@0.6.11" "dshmarket@1.88.1"
pnpm install
```

每次跨大版本升级后的自查顺序：

1. 读上游 `docs/upgrade-guide/<版本>/` 下新增的条目，`Change` 段末尾的 “Affected” 说明哪些插件面会变。
2. 对 profile 里每个非工作区插件跑一遍兼容性判定；工作区 link 的包（`@deepseek-ai/dsh-session-auto-resume` 等）跟仓库同版本，天然匹配。2026-12-16 合并后 `@deepseek-ai/dsh-cua-bundle` 已退休并由内置 `ui-cua` 接管，`_mytools/build/profile-plugins.json` 的 desktop 与 web 基线均已删掉它；`_mytools/build/fix-cua-integrity.ps1` 已改到 `packages/computer-use/cua-windows/native/bin`。
3. 重启后看宿主日志里有没有 `dsh: disabling profile plugin <id>: <reason>` 或 `dsh: skipping profile bundle "<name>": <reason>`，那才是真实的拒绝原因；插件页里“关掉的”和“被拒的”长得一样。

0.3.0 这轮还改了几处插件作者会碰到的 API（详见各 upgrade-guide 条目）：`@deepseek-ai/dsh-environment*` 全部改名 `exec-host*`（服务 `ctx.execHosts`、`ToolDefinition.host`）、`ctx.sessionActivities` 改名 `ctx.sessionPanelActivities`、`ctx.sessionProjections` 的 checkpoint 方法删除、`ctx.agentLoop.createAgent` 等移入 `ctx.agents`。本副本的树外插件没有用到这些（它们只 import `@deepseek-ai/schemastery` 与 `@deepseek-ai/dsh-credentials`），所以只处理了上面的版本声明。

## 合并上游时的固定冲突

`apps/desktop/README.i18n.yaml`、`packages/client/ui-sidebar-browser/README.i18n.yaml` 这两个摘要文件是本副本最容易假冲突的地方：本地补丁改了段落的正文，那一段的 `en`/`zh` 哈希行就与上游不同；一旦上游也改同一段落、也去动这两行，`git merge` 就报 content conflict，而正文里没有任何句子在打架。撞不撞取决于上游有没有动同一段——2026-11-25 合并 `2e39e70496`→`4b399c39a6` 时只有 `apps/desktop` 撞上；`ui-sidebar-browser` 上游没动该段，自动合并后保留的就是本地哈希。

处理方式固定三步（别手工挑哈希：那两行是正文的摘要，只有按合并后的正文重算才作数）：

```powershell
git checkout --theirs -- apps/desktop/README.i18n.yaml
git add apps/desktop/README.i18n.yaml
pnpm exec tsx scripts/verify-translation-pairing.ts --write apps/desktop/README.i18n.yaml
```

`--write` 会按**合并后**的中英正文重算该段摘要。实例：2026-11-25 合并 `2e39e70496`→`4b399c39a6` 就卡在这里，重算后 `installation-ownership` 段落记为 `e1b178730bb046f7` / `1d5fe6c686ef82d8`。

判断真冲突还是假冲突：`git diff $base HEAD -- <file>` 只看到哈希行变动，就是假冲突；看到正文行变动才需要人工判断本地那句话怎么落位。

2026-12-16 合并 `5cbf6b8d61` 时 `docs/development.i18n.yaml` 也撞了一次：上游重写了 `typescript-project-layout` 段并把 animator 路径改成 `packages/computer-use/cua-animations`，本地的 `.cache/tmp` 那一句保留在 animator 段之后；正文自动合并后按合并后的正文重算，该段摘要记为 `en: 14a8ea401089ce6f` / `zh: f50ad6575678c34e`。

顺序不能颠倒：本地补丁改动过的正文若被上游在同一段落重写，合并后要先确认补丁句子还在（例如 `git grep -n setFullscreen -- apps/desktop/README.md apps/desktop/README.zh.md`），再跑 `--write`；顺序反过来会把丢句子的文本盖章成「已确认」。

## 单列表会话行标题下方显示工作区名（ui-workspace）

需求：侧栏「视图选项 → 分组方式 → 单列表」时，每行会话标题下面用小一号字显示所属工作区名。平铺视图没有分组标题提供这个上下文，同名会话混在一起时认不出归属。

为什么必须改上游：现有扩展点 `sidebar.session.row.leading` 与 `sidebar.session.row.trailing` 都是 `inline: true` 的行内图标位，且 `sidebar.session.row.trailing` 在悬停时会被隐藏；`sidebar.session.row.hover` 只作用于悬停卡片。没有承载「标题下方第二行文字」的插槽，所以改动落在 `packages/client/ui-workspace` 本体。

实现：`deriveFlat` 多收 `workspaces`，用同文件已有的 `workspaceLabels()`（工作区标题；没有任何工作区列出该会话时退回其目录名）给每个 `SessionNode` 填 `workspace`。`SessionNodeItem` 只在有该字段时渲染第二行并加 `withWorkspace`：单列表行 44px，其余模式仍是 32px，分组视图与搜索结果不受影响。

重建（只改客户端 bundle，不需要全量 build）：

```powershell
pnpm exec tsc -b packages/client/ui-workspace/tsconfig.json
pnpm --filter @deepseek-ai/dsh-client-ui-workspace bundle
(Select-String packages\client\ui-workspace\lib\client.js -Pattern 'withWorkspace' -SimpleMatch).Matches.Value   # 应出现
pnpm exec vitest run packages/client/ui-workspace
```

生效要重启 DSH：host 启动时把每个插件的 client bundle 与 revision 记在内存里，浏览器刷新不会重新读盘。重启后侧栏切到「分组方式 → 单列表」，每行标题下应出现工作区名，行高约 44px；切回「按工作区」时行高仍是 32px。

## 合并上游时的冲突记录（2026-12-24，0.3.0-rc.4 → 0.4.0-alpha.1）

合并 `deepseek-ai/master` `e018ed8b99` 撞了五处，均已手工解决：

- `packages/deliverables/workspace-changes/src/recorder.ts`：上游把轮末快照提取成 `this.snapshot()`，Git filters 不可用时返回 `null` 并降级为只记录 file-tool 编辑；`record()` 的 `before/after` 改名。合并后的 `start()` 并行读 `this.snapshot()` 和 `headCommit()`，只在 `tree !== null` 时写入 `{ ...repository, tree, head }`；轮末 `unpushed(baseline, signal)` 用降级后的 `baseline`，只在 `sorted.length === 0` 时调用。
- `packages/client/ui-workspace/src/client/locales.ts`、`packages/client/ui-deliverables/src/client/locales.ts`：上游重写了俄语（`ru`）译文，冲突块与本地的 `menu.hideInFlatList`/`menu.showInFlatList`/`viewOptions.showFlatHidden`/`empty.flatHidden`/`empty.showFlatHidden`、`changes.unpushed` 相邻。取上游新译文并保留本地键。
- `packages/client/ui-workspace/README.i18n.yaml`：摘要哈希冲突；先确认合并后的 `README.md`/`README.zh.md` 仍含本地的单列表工作区名与隐藏会话段落，再 `git checkout --theirs` 后跑 `pnpm exec tsx scripts/verify-translation-pairing.ts --write packages/client/ui-workspace/README.i18n.yaml` 重算。
- `.gitignore`：上游在末尾新增 `/review-*.html`，紧邻本地追加的持仓档案忽略行；两条都保留。

### 0.4.0-alpha.1 的插件兼容处理（2026-12-24）

`@deepseek-ai/dsh-client-ui-sidechat`、`@deepseek-ai/dsh-feishu` 由 `0.3.0-rc.1` 升到 `0.4.0-alpha.1`，`dshmarket` 由 `1.88.7` 升到 `1.88.10`（其 `@deepseek-ai/dsh-settings` peer 才含 `^0.4.0-alpha.1`）；`_mytools/Plugins/dsh-ths-holdings/package.json` 的 `@deepseek-ai/dsh-credentials` peer 追加 `|| ^0.4.0-alpha.1`。其余 profile 插件（含全部 `@local/*`、`dsh-qq-plugin`、`ds-harness-remote@0.6.11`）实测已兼容。升级在 `$DSH_HOME\profiles\desktop` 内用 `pnpm add` 完成，profile 文件不进仓库。

0.4 起 `workspace` 与 `schedule` 存储域会迁到 v3，旧版本不能读回；首次启动前已备份到 `$DSH_HOME\build\backup-20261224-upstream-merge\`（含 profile 的 package.json 与锁文件）。

## 合并上游时的冲突记录（2026-12-30，0.4.0-alpha.1 → 0.4.1-alpha.1）

合并 `deepseek-ai/master` `c66d0951286`（从 12-23 的 `e018ed8b99` 起 637 个提交）时 8 个文件冲突，均已解决：

- `apps/desktop/README.i18n.yaml`、`docs/development.i18n.yaml`、`packages/client/ui-workspace/README.i18n.yaml`：摘要哈希冲突。先确认合并后的 `README.md`/`README.zh.md`、`docs/development.md`/`zh.md` 仍含本地补丁句子（`setFullscreen`、`.cache/tmp`、单列表工作区名与隐藏会话段落），再取 theirs 后跑 `pnpm exec tsx scripts/verify-translation-pairing.ts --write` 重算三段。
- `packages/client/ui-deliverables/src/client/ChangedFiles.tsx`：上游在卡片根节点加 `data-turn-card`；本地加 `listed && header`（空文件列表不渲染 header，只留 unpushed 提示）。两者都保留：`data-changed-files data-turn-card` 且 `singleFile === undefined ? listed && header : <>`。`Deliverables.tsx`、`ChangedFiles.module.css`、`locales.ts` 等其余 unpushed 改动自动合并成功。
- `packages/client/ui-workspace/src/client/rows/Rows.tsx`：上游把 `SearchResultItem` 及其 JSDoc、实现移到新文件 `rows/SearchResultItem.tsx`（并导出 `RowTranslate`、`sessionStatuses`、`SessionStatusDots`、`SessionHoverContent` 供新文件使用），同时保留本地对 `SessionNodeItem` 的改动：JSDoc 去掉 32px 限定并加入单列表 44px 与标题下工作区名说明、`.sessionText` 包裹标题与 `.workspace` 第二行。解冲突时删除 Rows.tsx 里旧的整个 SearchResultItem 块（采用上游迁移），保留本地 SessionNodeItem JSDoc。
- `packages/client/ui-workspace/src/client/rows/WorkspaceBrowser.tsx`：上游把原来的三元链重构成先判断 `normalizedQuery !== ''`（SearchResults）、再判断 `groupBy === 'flat'`（FlatList）否则 SessionTree，并改了隐藏的逻辑；本地给 FlatList 新增 `hiddenSessionIds`、`hiddenCount`、`onRestoreHidden`、`workspaces` 四个 props 与 FlatList 定义/deriveFlat 调用。采用上游新分支结构，在唯一的 FlatList 调用处补回这四个 props（`flatHiddenSessionIds`、`flatHiddenCount`、`actions.clearFlatHidden`、`orderedWorkspaces`）；`hiddenSessionIds` 等定义和 `ViewOptionsMenu`/`EmptySessions` 的自动合并结果都已核对。
- `packages/client/ui-workspace/tests/session-menu-actions.client.spec.ts`：上游把 `ctx.plugin` 改为 `ctx.use`，本地 bench 的 actions 增加了 `flatList: { view, setHidden }`；采用 `ctx.use` 并保留 flatList 字段与本地新增的 3 条隐藏菜单测试。
- `packages/computer-use/cua-windows/native/entry/WindowCapture.cs`：采用上游新实现，本地截图补丁退休（见上表）。`WindowGeometry` 的 `Pixels`/`Dpi` 校验与窗口改变检测仍在。

合并后验证：`pnpm run typecheck` 5/5 门通过；`ui-workspace`、`ui-deliverables`、`workspace-changes` 与 `apps/desktop` 的 `browser-guests`/`preload-app` 共 42 个测试文件、1,018 个用例通过（`workspace-changes` 需 `--testTimeout=120000`：这台机器上 git 子进程慢，默认 5s 超时会误报，放宽后全过）。非 `_mytools` 的 58 个本地补丁文件仍在，唯一去掉的是已退休的 `WindowCapture.cs`。

### 0.4.1-alpha.1 的插件兼容处理（2026-12-30）

按运行时规则（`semver.satisfies(version, range, { includePrerelease: true })`，`engines.dsh` 优先，否则检查所有 `@deepseek-ai/dsh*` peer）检查 `$DSH_HOME\profiles\desktop` 的 14 个依赖：`@deepseek-ai/dsh-client-ui-sidechat@0.4.0-alpha.1` 与 `@deepseek-ai/dsh-feishu@0.4.0-alpha.1` 的 peer 精确锁定 `0.4.0-alpha.1`，会被新运行时拒绝；已在 profile 内用 `pnpm add @deepseek-ai/dsh-feishu@0.4.1-alpha.1 @deepseek-ai/dsh-client-ui-sidechat@0.4.1-alpha.1` 升到 alpha tag 的 `0.4.1-alpha.1`，之后 14 个全部通过。其余通过的有 `dshmarket@1.89.1`、`ds-harness-remote@0.6.13`、`dsh-qq-plugin@1.0.6`、`dsh-ths-holdings@0.2.0` 与全部 `@local/*`。升级前的 profile `package.json`/`pnpm-lock.yaml` 备份在 `$DSH_HOME\build\backup-20261230-upstream-merge\`（`pnpm add` 还按 pnpm 的提示往 profile 的 `pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 加了几个 0.4.1-alpha.1 包名）。
