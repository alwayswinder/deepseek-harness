# 攒股收息日记 · B 站运营工具

给「攒股收息日记」这个 B 站账号用的本地工具：登录与账号校验、草稿归档、经用户明确要求后手动发布图文动态。

**写稿之前先读写作手册**：`../../skills/bili-diary/写作手册.md`。技术命令只解决“怎么发”，定位、结构、数字口径和用户反馈都在写作手册里。

**当前阶段：只搭好了本地功能和登录入口，不自动执行。**
没有定时发布、自动抓热点、自动从对话取素材并开写的入口。用户明确说“发”之前，只允许读资料、写本机草稿和预览；不得调用 `publish`。评论、私信、账号设置暂不代管，除非以后单独授权。

## 记在心里的规则

1. 用户说发才发。一次授权只对应当时确认的那篇草稿；修改后的稿子要重新确认。
2. 原始持仓、买卖金额、聊天记录只留在本机 `$DSH_HOME/bili-diary/`，不进仓库、不发到 B 站。公开稿的脱敏口径待用户规则确认。
3. 先在 QQ 给用户过目：正文 + 配图 + 拟发布时间。用户确认的那一版才可发布；不允许为了“试接口”擅自发一条再删除。
4. 内容定位是个人收息记录：不荐股、不带单、不预测股价、不承诺收益。事实与观点要分开；数字带日期和来源。正式规则待用户给出后更新这里。
5. 登录在本机做。二维码给用户扫，不索取、不打印、不提交密码、短信验证码或 cookie 值。
6. 不因为用户没在对话里指定“发”就自动发；也不把这些脚本挂进定时任务。

## 日常流程（用户点题后）

1. 读 `$DSH_HOME/bili-diary/` 里的草稿和 `$DSH_HOME/temp-space/holdings/positions.json`（持仓快照，先看 `updated_at`）。涉及个人交易只引用用户确认过的记录；回报到手机只讲金额和比例，不报份额。
2. 收集当日素材：大盘指数、两市成交额与近 5/20 日均额、持仓涨跌和量能、公告/资讯。已发生的事实与预测分开，旧研报注明原始日期。
3. 从当天对话里挑一个最有意思的点，写成一条动态，不当流水账。推荐结构：**今天一幕 → 一条收息常识/反思 → 给读者的一个问题**。**每篇正式日记必须有真实锚点**：至少写到当日真实的持仓表现、账户变动、成交或明确“今天没操作”的原因，再由此引出一条常识/反思；只有通用道理和提问的不是日记。没操作也可写真实持仓切片或等待的理由。12/17 发布的《第1天》只是开通账号的测试公告，是例外，不代表之后的正式格式。
4. 写正文到本机临时文件，用 `draft` 命令存草稿。需要配图时把最终图片路径一并存进草稿。然后 `show` 核对字数、数字、日期、脱敏和合规表述。
5. 把拟发正文、配图和草稿编号发给用户。等用户明确说“发/发吧/可以发”；记住原话放到 `--user-authorization`。
6. 用户确认后运行 `publish <草稿编号> --user-authorization "<用户原话>"`。它先校验收到的账号名字、校验 cookie、上传图片，再发布。
7. 成功后把 B 站链接发回 QQ，并保留本地已发布记录。若报 `unknown`：**不要重试**，先去 B 站账号主页核对是否已发出，再处理草稿状态。

## 命令

在 `E:\AI\DSH\_mytools\tools\bili-diary`（或换机器后本工具的副本目录）运行 `node .\bili-diary.mjs ...`。需要 Node 24+；扫码登录复用旁边的 `bili-dl/bili_login.py`。

```powershell
# 登录：生成本机二维码并等待扫码（要在后台运行，方便把二维码发给用户）
node .\bili-diary.mjs login --timeout 300

# 校验当前登录账号（不打印 cookie；要求名字为设置里的「攒股收息日记」）
node .\bili-diary.mjs status

# 本机草稿：可带 0–9 张 jpg/png/gif 图片；--replace 只在覆盖未发布的草稿时用
node .\bili-diary.mjs draft --id 2026-12-17-day-1 --title "第一条：为什么开始记收息日记" --text-file C:\temp\body.txt --image C:\temp\cover.png
node .\bili-diary.mjs draft --id <编号> --text "纯文本也可以"

# 列表和查看（纯本地）
node .\bili-diary.mjs list
node .\bili-diary.mjs show <编号>

# 用户明确说发之后才可运行；--dry-run 只校验账号并打印请求，不调用任何写接口
node .\bili-diary.mjs publish <编号> --user-authorization "用户明确说：发吧" --dry-run
node .\bili-diary.mjs publish <编号> --user-authorization "用户明确说：发吧"
```

`login` 会调 `bili_login.py` 生成 `$DSH_HOME/bili-diary/private/login-qr.png`，用 `send_to_qq` 发二维码图片，然后读终端输出。扫码状态：先“已扫码，等待手机确认”，用户确认后才成功。若过期/超时，重新登录一次；不要把旧二维码当新的发。

## 存储（都在本机，别提交）

| 位置 | 内容 |
| --- | --- |
| `$DSH_HOME/bili-diary/private/cookies.txt` | B 站登录 cookie，敏感，不进仓库、不打印值 |
| `$DSH_HOME/bili-diary/private/login-qr.png` | 当前登录二维码，短期有效 |
| `$DSH_HOME/bili-diary/drafts/<编号>/draft.json` | 草稿正文、状态、图片相对路径、发布后的动态号和链接 |
| `$DSH_HOME/bili-diary/drafts/<编号>/assets/` | 草稿图片副本 |
| `$DSH_HOME/bili-diary/audit.jsonl` | 保存草稿/发布尝试的审计；不含 cookie |

草稿状态：`draft`（待确认，可改写）→ `publishing`（正在调发布接口）→ `published`（有动态号）或 `failed`（平台明确拒绝，可查原因）；网络异常导致不确定时是 `unknown`，必须人工到 B 站核对，不能自动重试。已发布草稿不可被 `--replace` 覆盖。

## 实现和边界

- 发布走 B 站网页登录态的官方站内接口：先调用账号校验接口确认登录的是配置的账号名，图文先 `upload_bfs` 上传，再用 `POST /x/dynamic/feed/create/dyn?csrf=...` 创建动态。Cookie 里需要 `SESSDATA` 和 `bili_jct`（CSRF），只从本机 Netscape `cookies.txt` 读取。
- 正文原生支持换行。B 站若要求绑定手机号、等级、实名或触发风控，会由平台拒绝；此时把错误告诉用户，不绕过。真实发布链路要等用户第一次明确授权后才能端到端验证。
- `settings.json`：账号名、禁用自动发布/定时发布、正文上限 2000 字、最多 9 图。若账号改名要同步改配置；`status` 会显示名字是否匹配。
- 改动纯核心函数后运行 `node --test .\bili-diary.test.mjs`。测试用模拟网络和临时 DSH_HOME，不会真的发动态。
- API 结构参考：[bilibili-API-collect 的发布动态文档](https://github.com/pskdje/bilibili-API-collect/blob/main/docs/dynamic/publish.md) 和 2026-06-03 的 [动态 Feed 验证记录](https://raw.atomgit.com/gh_mirrors/bil/Bilibili-Live-API/raw/master/API.dynamic_feed.md)。B 站接口可能变，失败时先读错误，不要盲目重试。
