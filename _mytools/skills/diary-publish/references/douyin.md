# 抖音图文发布（2026-12-18 实测）

不用 computer-use。用系统 Chrome + 仓库 Playwright 操作**专用配置**。`<repo>` 是仓库根，`<DSH_HOME>` 是数据目录。

## 专用配置与登录

- 配置目录：`$DSH_HOME\douyin-auto-profile`，登录态等同凭据，只存 `$DSH_HOME`，别提交/外发。
- 已登录后可用 headless persistent 复用（12/18 用户关闭专用窗口后实测直接进已登录的内容管理）：

```js
const context = await chromium.launchPersistentContext('C:\\Users\\…\\.dsh\\douyin-auto-profile', {
  headless: true, executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  viewport: { width: 1440, height: 1000 }, args: ['--no-sandbox'],
})
```

- **还没登录时**用可见专用 Chrome（不要用用户日常 Chrome）：
  1. `Start-Process` Chrome，`--user-data-dir=$env:DSH_HOME\douyin-auto-profile --remote-debugging-port=9224 --remote-allow-origins=* --no-first-run --no-default-browser-check --window-size=1440,1000 --lang=zh-CN about:blank`；轮询 `http://127.0.0.1:9224/json/version`。
  2. Playwright `chromium.connectOverCDP('http://127.0.0.1:9224')`，goto `https://creator.douyin.com/`，等 8–15 秒（一开始只有抖音 logo，二维码稍后加载）。
  3. 二维码是页面里的 `data:image/png;base64,...` `<img>`（当时 naturalWidth 512，落在登录卡里；`document.images` 里按 `naturalWidth>=250 && getBoundingClientRect().x>600` 找），存成 PNG、最近邻放大 2 倍加白边，`send_to_qq` 发用户用抖音 App 扫。
  4. 用户说「过期了」时先别急着重发：先重连看 URL/文本是不是已进入 `/creator-micro/home`（12/18 实际已经登录成功）。真要重发再 `page.reload()`、等 8 秒取新 data PNG，比对 hash 确保是新码。
  5. 登录态持久化到该配置；正常关专用 Chrome，别强杀。

## 发布图文

1. 登录后的首页 `https://creator.douyin.com/creator-micro/home` 有「发布视频」「发布图文」「发布全景视频」「发布文章」。点「发布图文」用：`page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.innerText.includes('发布图文')).click())`（Playwright `getByText('发布图文').click()` 当时超时）。导航到 `https://creator.douyin.com/creator-micro/content/upload?default-tab=3`。
2. 上传页显示：图片推荐 jpg/jpeg/png/webp，单张 ≤50MB，最多35张，不支持gif；推荐比例 3:4、4:3。`page.locator('input[type=file]').first().setInputFiles(imagePath)`（1080×1440 PNG），等约12秒；自动跳到 `.../creator-micro/content/post/image?...`。
3. 若出现「Hi，我是发文助手…」引导，点 `getByRole('button', {name:'完成', exact:true})` 关闭。
4. 标题：`page.locator('input[placeholder="添加作品标题"]').fill(title)`。页面计数是 `标题/20`；12/18 用 `早盘+2000，还好尾盘收上来了😂` 显示 18/20。
5. 正文：`page.locator('[contenteditable="true"]').first().fill(body)`（placeholder「添加作品描述...」）。填后每行尾会带零宽字符 `\u200b`、`innerText.length` 会略大，这是编辑器行为，页面预览正常。以页面自己的 `N/1000` 计数为准（该次 421/1000）。填完若弹出 `#` 话题联想，点标题输入框让它失焦，`page.evaluate(() => scrollTo(0,0))` 后截图。
6. 预览/检查：右侧手机预览有标题、作者、封面数据卡、文字摘要；「发文助手」机器快检可显示「作品未见异常」（只作辅助，不等于平台审核通过）。检查标题、描述、配图张数、可见范围（公开）、立即发布，然后**等用户明确说「发」**。

## 点发布、短信验证、验收

- 点击：`page.getByRole('button', {name:'发布', exact:true})`（当时唯一，visible/enabled true；fixed 按钮 y≈1632 大于视口907，Playwright 会自动滚动并点）。
- **可能弹本人短信验证**：点后若 body 出现「接收短信验证码」「为确保是本人操作抖音账号，请输入当前手机号…收到的短信验证码」：这不是成功也不是失败，是暂停等用户。此时：
  - 可点一次「获取验证码」触发短信（12/18 一次成功，显示 58s 倒计时）；不要反复点。
  - 把弹窗截图发 QQ，告诉用户在**专用 Chrome 窗口**里自己输入验证码并点「验证」。**不要索取验证码/密码发到 QQ，不代填**。用户自己关窗口/输完，就重新连接或 headless 重开专用配置检查结果。
  - 过期可让用户点「获取验证码」重发；是否每次都会短信验证无法保证，新设备/新配置首次发布容易触发，同一配置之后可能不用。不要向用户承诺永远免验证。
- 用户在弹窗完成验证后，会跳到 `https://creator.douyin.com/creator-micro/content/manage?enter_from=publish`。刚进去列表可能短暂还是旧数据：等 6–10 秒；若窗口已被用户关闭，用 headless `launchPersistentContext($DSH_HOME\douyin-auto-profile)` 打开 `https://creator.douyin.com/creator-micro/content/manage` 等约9秒。
- **验收口径：** 页面 `body.innerText` 开头「内容管理 | 作品 (N)」数量较发布前 +1（12/18 从7变8）；最新第一条（按发布时间排序）就是刚发的作品：封面缩略图、标题/描述开头、日期时间（当时 `2026年12月18日 17:22`）、下方编辑/权限/置顶/分享/删除操作；用截图留证。如果首屏不是新作，先确认是否旧缓存/列表未刷新，别急着判定成功或重发。12/18 未从抖音取到公开分享链接，别编造。

## 文案口味（抖音图文）

- 标题用口播式反差/悬念，短、具体：例如当天的是 `早盘+2000，还好尾盘收上来了😂`，比小红书版更直白。
- 正文按口播节奏一行一句，段落之间空一行，少用项目符号堆叠；保留真实数字和用户原话（「又是极致缩量，又是高开低走，小赚就是不亏，这样的行情还是多睡觉少操作吧😴」）；最后放自嘲/反思、互动问题、免责声明、话题标签。
- 图片用同一天的 3:4 数据卡即可（1080×1440）；作者名、UID、登录 Cookie 不写进公开 skill。
