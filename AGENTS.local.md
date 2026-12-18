# 个人工作副本约定

> 本文件是本地覆盖层（`AGENTS.local.md`），不属于 DeepSeek 官方仓库。

## 工作方式

- **先取证再说话，不猜状态。** 结论只要涉及「现在到底是什么情况」——进程或服务在不在跑、跑的是哪一版、某个文件或配置当前是什么值、某个操作有没有生效——就先实际测量再下结论：进程启动时间与命令行、文件 mtime 与哈希、`Test-Path`/`Get-Item`、依赖是 `link:` 还是 `file:` 副本、日志内容。测不到证据就直说「不确定」，不要拿推断当事实。
- **旧结论不等于现状**：上一轮量到的状态可能已经变了（重启过、改过、切换过），每轮重新取证，不把上一轮的话原样搬到这一轮。
- **报状态时连证据一起给**：哪条命令、看到什么，让人能当场复核。
- **思考过程用中文书写。** 推理、权衡、排查过程一律用中文；代码、命令、文件路径、专有名词保持原样，不翻译。这样折叠态的思考预览直接就是中文，不必依赖显示层机器翻译。

## 仓库性质

- 本工作副本是 DeepSeek 官方仓库 fork 到个人 git 的：`origin` = `alwayswinder/deepseek-harness`，上游 remote 本机叫 **`upstream`**（另一台机器可能叫 `deepseek-ai`，`update-and-build.bat` 两个名字都认）。更新方式是合并上游 `master`。
- 个人改动只有下面这些，其余文件必须与上游一致；上游文件的那几处补丁记在 [UPSTREAM.md](_mytools/Plugins/dsh-littleIcon/UPSTREAM.md)，改动要往里追加：
  - `_mytools/**`，以及本文件 `AGENTS.local.md`；
  - `apps/desktop/src/main.ts`、`browser-guests.ts`、`ipc.ts`、`preload-app.ts`，以及 `apps/desktop/tests/browser-guests.spec.ts`、`preload-app.spec.ts`；
  - `apps/desktop/` 的三份 README（`README.md`、`README.zh.md`、`README.i18n.yaml`），为 preload 暴露面补了 `dshDesktop.window.setFullscreen` 一句；
  - `packages/client/ui-sidebar-browser/`（`src/types.ts` 与三份 README）；
  - `packages/client/ui-workspace/`：单列表会话行标题下显示工作区名、在单列表中隐藏会话（`src/client/tree.ts`、`rows/WorkspaceBrowser.tsx`、`rows/Rows.tsx`、`rows/Rows.module.css`、`stores.ts`、`index.ts`、`locales.ts`、`session-actions/context-menus.tsx`、对应 `tests/` 与三份 README）；
  - `.gitignore`（`.pnpm-tools/`、`_mytools/build/dsh-web*.log`、`.workbuddy/` 三行）。

## 多机使用

- 多台 Windows 机器共用本副本，改动要按「换一台机器也正确」来写，不能只在当前机器上可用。
- 不写死盘符、用户名或绝对路径：脚本从自身位置（`%~dp0`）推导仓库路径；用户数据目录统一读 `$DSH_HOME`——未设置或只有空白时回退 `~/.dsh`、展开开头的 `~`、转成绝对路径，与 harness 的 `resolveDshHome` 一致。
- Windows 批处理保持 CRLF 换行（`_mytools/.gitattributes` 固定 `*.bat text eol=crlf`）；`echo` 里带括号的文字不要直接写进 `( ... )` 块，cmd 会把括号当成块边界并报错。
- DSH 的启动与构建脚本都在 `_mytools/build/` 下；插件自带的测试与工具脚本跟各自插件走。
- 树外插件放 `_mytools/Plugins/`，由 `build\start-dsh.bat`（web）与 `build\start-desktop.bat`（desktop）注册。profile 里装的是链接还是副本**按实测，不能按插件名想当然**：`link:`（junction）时 profile 加载的就是源码本身，没有副本要同步；只有 `file:` 装成的副本才由 `build\sync-plugins.bat` 刷新（它每次启动都会实测链接类型再决定要不要复制）。生效时机同样分开看：宿主半边（`index.js`、`client.js`）要重启 DSH；插件自己另起的独立进程（桌宠 `pet/pet.ps1`、`assets/`、`labels.json`）只需重启那个进程。
- 个人 skill 放 `_mytools/skills/`，同一对启动脚本用 `build\ensure-skills.ps1` 把每个目录以 junction 挂进 `$DSH_HOME\skills\`；加载器读的就是仓库这一份，改完重启 DSH 即生效。悬空链接（换机器、挪仓库后）由它删掉重建。
- 第三方插件的跨机基线：`$DSH_HOME\profiles\<name>\package.json` 是唯一的安装记录，不随仓库同步。`_mytools/build/profile-plugins.json` 声明每个 profile 该有哪些插件与 `dsh.profile.bundles` 行，`build\ensure-profile-plugins.ps1 -Profile <web|desktop>` 在每次启动时幂等补齐：`link:`／`file:` 按仓库根换算绝对路径（两者指向同一目录时不改写，免得和 `dsh plugin add` 记下的前缀来回翻），npm 包只补缺失、不升降级既有版本；全齐时只读一次文件、不联网。`-PlanOnly` 只报告不写。新机器第一次启动时 profile 还没建，脚本跳过，第二次启动起生效。
- `$DSH_HOME` 下的凭据、会话、账本与 profile 安装记录（含本机绝对路径）按机器独立，不随仓库同步。
- **Node 版本跟上游走**：`engines.node` 现在是 `^24.22.3 || >=26.13.1`（2026-11 从 `>=24.9.0` 抬上来），每台机器都要装进这个区间。低于下限时 `pnpm install` 只打 `[WARN] Unsupported engine`、不拦构建，很容易一路带病跑下去，看到就该升。升级用 nodejs.org 的 win-x64 MSI（`msiexec /i <msi> /qn /norestart`，先用 `SHASUMS256.txt` 校 SHA256）；全局包装在 `%APPDATA%\npm`，`pnpm` 不受影响。

## 改动边界

- 只在 `_mytools/` 下修改、新增、删除内容（个人工具、脚本、插件、笔记）；新增文件也放这里，不要在上游目录（`packages/`、`apps/`、`scripts/`、`docs/`、`snapshots/` 等）里新增个人文件。
- 上游文件保持与官方一致：不重构、不顺手修 bug、不调格式；上游的测试、快照、脚本、文档也不为了让检查通过而改。
- 确实要改上游文件时：先说明改哪个、为什么必须改、有没有只改 `_mytools/` 或 `$DSH_HOME` 的替代方案；首选替代是用户配置写 `$DSH_HOME`（`settings.yaml`、`profiles/`）、插件与脚本放 `_mytools/`；得到明确同意后再改，并在回复中说明下次合并上游会带来冲突，改完记进 UPSTREAM.md。

## 工作产物

- **产物不进仓库，统一放 `D:\AI`**：`D:\AI\work`（3ds Max / Unreal 验证取证：场景副本、日志、截图、报告）、`D:\AI\Projects`（个人项目：`remotion\` 视频工程、`ai-game\` 战斗 demo）。桌宠的截图与音乐本来就指向 `D:\AI\Tmp`、`D:\AI\Music`。
- **例外：`_mytools/game/` 留在仓库里**（2026-11 决定，与上一行相反）：像素小游戏的源码要随仓库同步到两台机器，所以不进 `D:\AI`；目前只有 `dusk-patrol`（纯 HTML/CSS/JS，`shots\` 只提交 README 引用的几张，其余由游戏目录自己的 `.gitignore` 排除）。新增游戏同样放 `_mytools/game/<名称>/`。
- **`D:\AI\Note` 弃用**（2026-11-01）：不再往这里写新东西。重要信息进**个人隐私库**，临时产物进 `D:\AI\Tmp\<YYYY-MM-DD>\`（按日期子目录存放；清理时整目录删掉 30 天以前的即可）；已有内容保持不动，需要时再逐个迁走。
- `D:\AI\Tmp` 根目录只放当天的散落文件；桌宠截图固定写 `D:\AI\Tmp\shots\`，需要归档时按文件修改时间把根目录条目移进对应的日期子目录。
- **个人隐私库的路径按机器查，不要写死**：两台机器上它的位置不同，以 **temp-space 插件的当前数据目录**为准——先看 `$DSH_HOME/temp-space.location.json`（插件页「路径」选过的值），没有就看所用 profile 的 `cordis.patch.yml` 里 `dsh-temp-space` 的 `dataDir`。`D:\AI` 下的 `Tmp`、`work`、`Projects` 两台机器一致，可以直接写。
- 2026-10-20 起 `_mytools\Mode\dsh-3dsmax\work`、`_mytools\Mode\dsh-unreal\work`、`_mytools\Projects`、`_mytools\ai-game` 已搬到上面这些位置，仓库里不再有旧目录；3ds Max / Unreal 文档里写的落点就是 `D:\AI\work`（`Mode\*\work` 这个相对路径不再成立）。
- 两个 Mode 的 `.gitignore` 仍忽略 `/work/`：那只是防止有人在仓库里误建后被提交，看到它出现就说明流程写错了位置。
- 搬动 `D:\AI\Projects\remotion` 下的工程时注意 `node_modules` 是指向 `$DSH_HOME\data\dsh-remotion\runtime\node_modules` 的 junction，`robocopy` 要带 `/XJ` 并在目标处重建链接，否则会整份复制运行时。
- 盘符只出现在文档和上面这些落点说明里；脚本仍按「不写死盘符」从自身位置推导。换一台没有 D 盘的机器时，按该机实际盘符替换这几条路径。

## 提交与推送

- **未经同意不提交**：只有明确说「提交」才做；改完先汇报改动与验证结果，等确认。
- **提交即推送，禁止只提交不推送**：拿到提交授权后，`git commit` 完立刻 `git push origin master`，本地不留未推送的提交；merge 产生的提交同样如此。推送失败（网络、权限、钩子）当场报告，不让它静默攒着；用户明确说「先只提交、别推」时才例外。
- **推送前先 `git fetch origin`**：远程有新提交就先合并再推；改写历史只用 `--force-with-lease`，拒绝裸 `--force`。
- 提交信息用中文书写，保留 Conventional Commits 的类型与范围前缀，例如 `fix(_mytools/deepseek-usage): 去掉对话条里重复的 token 数`。
- 已推送的英文提交不追溯修改。

## 「更新上游」自动更新 + 构建流程

说一句「更新上游」（或类似意思）就跑 `_mytools/build/update-and-build.bat`（上游 remote 名由脚本自己解析）：

1. **`--check` 预检**：git、上游 remote、node、pnpm 可用；工作树没有未提交的改动（未跟踪文件不算）、没有进行中的 merge。有问题先停下汇报。
2. **更新**：`git fetch <上游>` → `git merge --no-edit <上游>/master`；有冲突就 `git merge --abort` 停下，**逐条处理并汇报**，不硬解、不带着冲突去构建（脚本 exit 2）。
3. **合并后立即推送**：merge 完成就 `git push origin master`，不再等「推送」指令；本地本来就有未推送提交时，即使上游「已是最新」也补推一次。推送失败当场报告，构建照常继续。
4. **preflight**：`node _mytools/build/preflight.mjs --mode desktop`；有 error 时返回 2，停下修好再跑（update-and-build.bat 此时 exit 3）；只有 warning 时正常退出 0、继续。
5. **写契约**：`write-resume-plan.ps1` 把仓库、revision、日志路径与预期产物清单写进 `$DSH_HOME\build\resume-plan.json`，供构建结束后的 turn 核验。
6. **构建**：`build.bat --detached --restart --log <日志>`。完整构建会停掉本副本的 Electron，而本会话跑在它的进程树里——**被停瞬间这一轮 turn 必然中断，这是机制不是失败**；detached 构建脱离进程树活到结束，成功后自动把 app 拉回来，会话存在 `$DSH_HOME\sessions`。
7. **收尾**：app 回来后读 `resume-plan.json` 与 `$DSH_HOME\build\last-build.json`（外加日志）核对产物；detached 进程被 Ctrl+C / `0xC000013A` 打断也要从日志定位并修好，不允许静默烂尾。

「更新」（fetch + merge + push，含 merge commit）在说「更新上游」时即视为已授权。
