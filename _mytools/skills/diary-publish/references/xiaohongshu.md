# 小红书图文发布（2026-12-18 实测；**已停用，禁止执行**）

> **2026-12-21 用户明确指示：以后日记发布排除小红书，平台不允许借助 AI 发布作品。** 本文件只保留作历史记录，不是当前发布流程；不要为小红书生成发布版、启动专用配置、打开创作/发布页或代填代发。当前流程只做 B站和抖音，见 [`../SKILL.md`](../SKILL.md)。

不用 computer-use。用系统 Chrome + 仓库里已有的 Playwright 驱动**专用配置**，和用户日常浏览器完全分开。以下 `<repo>` 是仓库根，`<DSH_HOME>` 是数据目录。

## 专用配置与登录

- 配置目录：`$DSH_HOME\xhs-auto-profile`。它是登录态，等同凭据；只在 `$DSH_HOME`，不要提交、不进临时清理目录。
- 已登录后先试无界面：

```js
import { chromium } from '<repo>/node_modules/.pnpm/playwright@1.61.1/node_modules/playwright/index.mjs'
const context = await chromium.launchPersistentContext('C:\\Users\\…\\.dsh\\xhs-auto-profile', {
  headless: true, executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  viewport: { width: 1280, height: 800 }, args: ['--no-sandbox'],
})
const page = context.pages()[0] ?? await context.newPage()
await page.goto('https://creator.xiaohongshu.com/new/home', { waitUntil: 'domcontentloaded' })
```

  等 5–7 秒读 `body.innerText`：含「发布笔记」且没有「短信登录/APP扫一扫」＝已登录；最后用 `await context.close()`（不是强杀进程）。
- **需要重新登录时用可见的专用窗口**（headless 扫码曾触发风控 300012，不可靠）：
  1. PowerShell `Start-Process` 系统 Chrome，参数至少 `--user-data-dir=$env:DSH_HOME\xhs-auto-profile --remote-debugging-port=9223 --remote-allow-origins=* --no-first-run --no-default-browser-check --window-size=1440,1000 --lang=zh-CN about:blank`；轮询 `http://127.0.0.1:9223/json/version`。
  2. Playwright `chromium.connectOverCDP('http://127.0.0.1:9223')`；打开 `https://creator.xiaohongshu.com/login`，等 4–5 秒。若显示短信登录，点登录卡右上角的粉色二维码角标（该次视口1427×907，CSS坐标约 `(1270,300)`，`page.mouse.click`）。切换后页面出现 `APP扫一扫登录` 和一张 `data:image/png;base64,...` 的二维码图。
  3. 从 `document.images` 取 `naturalWidth>=200` 的 data PNG，写成本地 PNG，最近邻放大并加白边（244px -> 1072px 即可），用 `send_to_qq` 发用户扫。用户确认「可以了」后回首页看已登录，不要仅凭用户消息假设。
  4. 正常关 Chrome：`const s = await browser.newBrowserCDPSession(); await s.send('Browser.close')`，等端口消失。不要用 `taskkill /F`/`Stop-Process -Force` 强杀已登录的配置（曾丢过会话）。
- **不要复制用户日常 Chrome 的 Cookies 来复用登录态**：运行中的 Chrome 锁住 Cookie DB，强制关闭复制还丢过用户标签/会话。专用配置是正路。

## 找发布页与填草稿

- 首页「发布图文笔记」用 Playwright 找文本的 Invoke 祖先或 `/new/home` 的卡片点击后，实际会进入图文上传页。也可直接开：
  `https://creator.xiaohongshu.com/publish/publish?from=menu&target=image`
- 页面文字：「上传图片，或写文字生成图片」「最大32MB」「png、jpg、jpeg、webp；不支持gif」「图片比例推荐3:4至2:1、分辨率不低于720×960」「草稿箱」；一条图文最多 18 张的显示量（`1/18`）。我们的 1080×1440 第3天数据卡直接可用。
- `page.locator('input[type=file]').first().setInputFiles(imagePath)` 后等约 12 秒。会跳图文编辑页、出现一次性引导：点击 `getByRole('button',{name:'我知道了'})` 关闭。页面有「图片编辑」「草稿箱」和右侧手机预览。
- 标题：`page.locator('input[placeholder="填写标题会有更多赞哦"]').fill(title)`；控制 ≤20 字（emoji 可能占 2 个 JS 码元，别只看汉字数）。
- 正文：`page.locator('[contenteditable="true"][role="textbox"]').first().fill(body)`。是 tiptap/ProseMirror；`innerText` 里行间会多出空行、尾部有零宽字符，但页面预览和计数正常。**以页面底部自己的 `N/1000` 计数为准**；该次 403/1000。填完点一次标题框（或 Esc/点空白）收起话题联想下拉；截图前滚回顶部。
- 没发布前可以停在填好的页面，标题/正文/配图都放任本地；不要点底部按钮。

## 用户说「发」后点发布

底部操作条在 shadow DOM/自定义元素里，**普通 `getByText('发布')`、`document.querySelectorAll('button')` 找不到**。当时视口 CSS 1427×907、DPR1.25，截图1784×1134；红按钮中心 CSS 约 `(766,862)`。先 `page.evaluate(() => document.elementFromPoint(x,y)?.tagName)` 确认为 `XHS-PUBLISH-BTN`，再 `page.mouse.click(x,y)`（或 CDP mouse）。不要凭旧坐标在其他视口硬点，先截图定位。

点后约 3 秒：URL 变 `https://creator.xiaohongshu.com/publish/success?...`，`body.innerText` 有「发布成功」「3 秒后返回发布页」→ 这是真成功。关浏览器前先验收。

## 验收与链接

1. success 页会自动回 `/publish/publish?...`。要查作品：开 `https://creator.xiaohongshu.com/new/home`，点页面文字「笔记管理」（`getByText('笔记管理',{exact:true})`）→ URL `https://creator.xiaohongshu.com/new/note-manager`。不要直接试 `/creator/notes`（会 404）。SPA 的 `document.title` 可能滞后显示“你访问的页面不见了”，以 URL、页面内容为准。
2. `body.innerText` 或 `.note-card`：应有刚发的标题、时间（当时是 `2026-12-18 17:01`）、首图缩略图；`全部` 数增加。点 `已发布` 标签，确认作品还在列表，才算真正完成。
3. 取公开链接：点笔记卡片里的**第一张缩略图 `<img>`**（点标题文字不一定跳转）。它会在同一 CDP context 开新 page，URL 形如
   `https://www.xiaohongshu.com/explore/<noteId>?xsec_token=...&xsec_source=pc_creatormng`
   保留 `xsec_token`；当时手写不带 token 的 `/explore/<id>` 被 404。`page.title()` 应变成「<标题> - 小红书」；`meta[name="description"]` 含完整正文，`document.images` 含 1080×1440 的封面图，作者显示在公开页。把该 URL 发用户。
4. `.note-card` 的 `data-impression` 属性含 JSON，里面有 `noteId`（备用取 id）。不要把它和 `xsec_token` 分开使用。

## 文案口味（小红书）

- 标题短、有情绪，不用“震惊/重磅”，不夸大。例：`小赚就是不亏😴极致缩量的一天`（14 个可见字）。
- 正文开头第一句放最抓人的当天实盘锚点；中间用短段 + emoji 要点（📉）列 3–4 个量能事实；末尾放自己的反思、给读者的具体问题、固定免责声明和 5 个话题标签。约400字，手机一屏多可读完。
- 小红书页面底部自行计算的字数（当时 403/1000）和本地 raw 字符数不同，最终以页面为准；发布前用户已看过的标题/正文/图不可擅改。
