#!/usr/bin/env node
// 攒股收息日记的 B 站运营工具：本地草稿、账号检查、经用户明确要求后手动发布动态。
// 不启动定时发布，也不提供自动执行入口。
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { randomInt } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const TOOL_DIR = dirname(fileURLToPath(import.meta.url))
const SETTINGS_FILE = join(TOOL_DIR, 'settings.json')
const LOGIN_SCRIPT = join(TOOL_DIR, '..', 'bili-dl', 'bili_login.py')
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const API_ROOT = 'https://api.bilibili.com'
const REQUIRED_COOKIES = ['SESSDATA', 'bili_jct']
const IMAGE_TYPES = new Map([
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.gif', 'image/gif'],
])

function nowIso() {
  return new Date().toISOString()
}

export function loadSettings() {
  return JSON.parse(readFileSync(SETTINGS_FILE, 'utf8'))
}

function dshHome() {
  return process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')
}

export function getPaths() {
  const root = join(dshHome(), 'bili-diary')
  const draftsDir = join(root, 'drafts')
  return {
    root,
    draftsDir,
    cookies: join(root, 'private', 'cookies.txt'),
    loginQr: join(root, 'private', 'login-qr.png'),
    loginState: join(root, 'private', 'login-state.json'),
    audit: join(root, 'audit.jsonl'),
  }
}

function assertDraftId(id) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(id ?? '')) {
    throw new Error('草稿编号只能用英文字母、数字、短横线或下划线，1–80 个字符。')
  }
}

function draftDir(id) {
  assertDraftId(id)
  return join(getPaths().draftsDir, id)
}

function draftJson(id) {
  return join(draftDir(id), 'draft.json')
}

function atomicWrite(path, text) {
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}.tmp`
  writeFileSync(temporary, text, 'utf8')
  renameSync(temporary, path)
}

function appendAudit(event) {
  const p = getPaths()
  mkdirSync(p.root, { recursive: true })
  appendFileSync(p.audit, `${JSON.stringify({ at: nowIso(), ...event })}\n`, 'utf8')
}

function normalizeText(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n').trim()
}

function validateText(text, settings) {
  const normalized = normalizeText(text)
  if (!normalized) throw new Error('正文为空。')
  if ([...normalized].length > settings.maxTextCharacters) {
    throw new Error(`正文超过 ${settings.maxTextCharacters} 字的本地上限。`)
  }
  return normalized
}

export function createDraft({ id, title = '', text, imagePaths = [], replace = false }) {
  const settings = loadSettings()
  assertDraftId(id)
  const folder = draftDir(id)
  if (existsSync(folder)) {
    if (!replace) throw new Error(`草稿 ${id} 已存在；要改写草稿请明确传入 replace。`)
    const old = JSON.parse(readFileSync(draftJson(id), 'utf8'))
    if (old.status === 'published' || old.status === 'publishing' || old.status === 'unknown') {
      throw new Error(`草稿 ${id} 状态为 ${old.status}，不能覆盖。`)
    }
    rmSync(folder, { recursive: true, force: true })
  }
  if (imagePaths.length > settings.maxImages) throw new Error(`最多允许 ${settings.maxImages} 张图片。`)
  const normalized = validateText(text, settings)
  for (const source of imagePaths) {
    if (!existsSync(source)) throw new Error(`图片不存在：${source}`)
    if (!IMAGE_TYPES.has(extname(source).toLowerCase())) throw new Error(`仅支持 jpg / png / gif：${source}`)
  }
  mkdirSync(folder, { recursive: true })
  const images = []
  for (const [index, source] of imagePaths.entries()) {
    const ext = extname(source).toLowerCase()
    const filename = `${String(index + 1).padStart(2, '0')}-${basename(source, extname(source)).replace(/[^\w\u4e00-\u9fff-]+/g, '-').slice(0, 50) || 'image'}${ext === '.jpeg' ? '.jpg' : ext}`
    const relative = `assets/${filename}`
    mkdirSync(join(folder, 'assets'), { recursive: true })
    copyFileSync(source, join(folder, relative))
    images.push(relative)
  }
  const draft = {
    id,
    title: String(title ?? '').trim(),
    text: normalized,
    images,
    status: 'draft',
    createdAt: nowIso(),
    publishedAt: null,
    remoteId: null,
    url: null,
  }
  atomicWrite(draftJson(id), `${JSON.stringify(draft, null, 2)}\n`)
  appendAudit({ event: 'draft_saved', id, characters: [...normalized].length, images: images.length })
  return draft
}

export function loadDraft(id) {
  const file = draftJson(id)
  if (!existsSync(file)) throw new Error(`草稿 ${id} 不存在。`)
  return JSON.parse(readFileSync(file, 'utf8'))
}

function saveDraft(draft) {
  atomicWrite(draftJson(draft.id), `${JSON.stringify(draft, null, 2)}\n`)
}

export function listDrafts() {
  const dir = getPaths().draftsDir
  if (!existsSync(dir)) return []
  const drafts = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const file = join(dir, entry.name, 'draft.json')
    if (!existsSync(file)) continue
    const d = JSON.parse(readFileSync(file, 'utf8'))
    drafts.push({
      id: d.id,
      title: d.title,
      status: d.status,
      images: d.images?.length ?? 0,
      characters: [...String(d.text ?? '')].length,
      createdAt: d.createdAt,
      publishedAt: d.publishedAt ?? null,
      url: d.url ?? null,
    })
  }
  return drafts.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
}

// Netscape cookies.txt 是现有 bili_login.py 的输出。这里只读入内存，绝不回显 cookie 值。
export function parseNetscapeCookies(text, nowSeconds = Date.now() / 1000) {
  const cookies = new Map()
  for (const line of String(text).split(/\r?\n/)) {
    if (!line || (line.startsWith('#') && !line.startsWith('#HttpOnly_'))) continue
    const parts = line.replace(/^#HttpOnly_/, '').split('\t')
    if (parts.length < 7) continue
    const [domain, , , , expires, name, ...valueParts] = parts
    if (!domain.endsWith('bilibili.com')) continue
    const expiresAt = Number(expires)
    if (Number.isFinite(expiresAt) && expiresAt > 0 && expiresAt < nowSeconds) continue
    cookies.set(name, { value: valueParts.join('\t'), domain })
  }
  return cookies
}

function readCookieJar(path = getPaths().cookies) {
  if (!existsSync(path)) throw new Error('尚未登录 B 站：本机还没有 cookies.txt，请先完成扫码登录。')
  const cookies = parseNetscapeCookies(readFileSync(path, 'utf8'))
  const missing = REQUIRED_COOKIES.filter((name) => !cookies.has(name))
  if (missing.length) throw new Error(`登录态不完整，缺少必要 cookie：${missing.join('、')}。请重新扫码登录。`)
  return cookies
}

function cookieHeader(cookies) {
  return [...cookies].map(([name, value]) => `${name}=${value.value}`).join('; ')
}

function browserHeaders(cookies) {
  return {
    'User-Agent': UA,
    Referer: 'https://www.bilibili.com/',
    Origin: 'https://www.bilibili.com',
    'Accept-Language': 'zh-CN,zh;q=0.9',
    Cookie: cookieHeader(cookies),
  }
}

async function readApiJson(response) {
  const raw = await response.text()
  try {
    return JSON.parse(raw)
  } catch {
    throw new Error(`接口返回非 JSON（HTTP ${response.status}）：${raw.slice(0, 160)}`)
  }
}

export async function fetchAccount({ cookies, fetchImpl = fetch } = {}) {
  const jar = cookies ?? readCookieJar()
  const response = await fetchImpl(`${API_ROOT}/x/web-interface/nav`, {
    headers: { ...browserHeaders(jar), Accept: 'application/json, text/plain, */*' },
  })
  const json = await readApiJson(response)
  if (json.code !== 0 && json.code !== -101) throw new Error(`读取 B 站登录态失败（code ${json.code}）：${json.message ?? json.msg ?? ''}`)
  if (json.code === -101 || !json.data?.isLogin) throw new Error('B 站登录态无效或已过期，请重新扫码登录。')
  return {
    mid: json.data.mid,
    uname: json.data.uname,
    level: json.data.level_info?.current_level ?? null,
    isLogin: true,
  }
}

export function buildDynamicPayload({ text, pics = [], mid, nowMs = Date.now(), nonce = randomInt(0, 10000) }) {
  if (!text || !String(text).trim()) throw new Error('动态正文不能为空。')
  if (!mid) throw new Error('缺少登录账号 mid，不能生成发布参数。')
  const uploadId = `${mid}_${Math.floor(nowMs / 1000)}_${String(nonce).padStart(4, '0')}`
  const dynReq = {
    content: { contents: [{ raw_text: text, type: 1, biz_id: '' }] },
    scene: pics.length ? 2 : 1,
    meta: { app_meta: { from: 'create.dynamic.web', mobi_app: 'web' } },
    attach_card: null,
    upload_id: uploadId,
  }
  if (pics.length) dynReq.pics = pics
  return { dyn_req: dynReq }
}

async function uploadPicture({ file, cookieJar, csrf, headers, fetchImpl }) {
  const ext = extname(file).toLowerCase()
  const type = IMAGE_TYPES.get(ext)
  if (!type) throw new Error(`不支持的图片类型：${file}`)
  const form = new FormData()
  form.append('file_up', new Blob([readFileSync(file)], { type }), basename(file))
  form.append('category', 'daily')
  form.append('biz', 'new_dyn')
  form.append('csrf', csrf)
  const response = await fetchImpl(`${API_ROOT}/x/dynamic/feed/draw/upload_bfs`, {
    method: 'POST',
    headers: { ...headers, Accept: 'application/json, text/plain, */*' },
    body: form,
  })
  const json = await readApiJson(response)
  if (json.code !== 0 || !json.data?.image_url) {
    throw new Error(`图片上传失败（code ${json.code}）：${json.message ?? json.msg ?? '未返回图片地址'}`)
  }
  return {
    img_src: String(json.data.image_url).replace(/^http:/, 'https:'),
    img_width: Number(json.data.image_width),
    img_height: Number(json.data.image_height),
    img_size: Number(json.data.img_size),
  }
}

function publicAccountMismatch(account, settings) {
  return settings.accountName && account.uname !== settings.accountName
}

export async function publishDraft(id, { userAuthorization = '', dryRun = false, fetchImpl = fetch } = {}) {
  if (!userAuthorization.trim()) {
    throw new Error('拒绝发布：本轮没有用户明确要求发布的授权。只有用户明确说“发”之后，才能带授权说明调用 publish。')
  }
  const settings = loadSettings()
  const draft = loadDraft(id)
  const text = validateText(draft.text, settings)
  if (!['draft', 'failed'].includes(draft.status ?? 'draft')) {
    throw new Error(`草稿 ${id} 当前状态为 ${draft.status}，不能直接发布。若上次结果未知，请先到 B 站核对，避免重复发帖。`)
  }
  const cookieJar = readCookieJar()
  const account = await fetchAccount({ cookies: cookieJar, fetchImpl })
  if (publicAccountMismatch(account, settings)) {
    throw new Error(`当前登录账号是「${account.uname}」，不是配置的「${settings.accountName}」；拒绝发布。请确认扫码登录的是正确账号。`)
  }
  const absoluteImages = (draft.images ?? []).map((item) => resolve(draftDir(id), item))
  if (absoluteImages.length > settings.maxImages) throw new Error(`图片多于 ${settings.maxImages} 张。`)
  for (const file of absoluteImages) if (!existsSync(file)) throw new Error(`草稿图片不存在：${file}`)
  if (dryRun) {
    return {
      dryRun: true,
      account: { uname: account.uname, mid: account.mid },
      images: absoluteImages,
      payload: buildDynamicPayload({ text, pics: absoluteImages.map((file) => ({ img_src: '<uploaded-image>', file })), mid: account.mid }),
    }
  }
  const csrf = cookieJar.get('bili_jct').value
  const headers = browserHeaders(cookieJar)
  const pics = []
  for (const file of absoluteImages) {
    pics.push(await uploadPicture({ file, cookieJar, csrf, headers, fetchImpl }))
  }
  const payload = buildDynamicPayload({ text, pics, mid: account.mid })
  // 从这里开始是可能已发出去的请求。先落盘 publishing；网络异常时改成 unknown，必须先人工核对。
  draft.status = 'publishing'
  draft.attemptAt = nowIso()
  draft.userAuthorization = userAuthorization.trim().slice(0, 300)
  saveDraft(draft)
  let json
  try {
    const response = await fetchImpl(`${API_ROOT}/x/dynamic/feed/create/dyn?csrf=${encodeURIComponent(csrf)}`, {
      method: 'POST',
      headers: { ...headers, Accept: 'application/json, text/plain, */*', 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    json = await readApiJson(response)
  } catch (error) {
    draft.status = 'unknown'
    draft.lastError = `发布请求异常：${String(error.message).slice(0, 300)}`
    saveDraft(draft)
    appendAudit({ event: 'publish_result_unknown', id, error: draft.lastError })
    throw new Error(`发布结果不确定，先不要重试。请到 B 站账号主页核对是否发出。${draft.lastError}`)
  }
  if (json.code !== 0) {
    draft.status = 'failed'
    draft.lastError = `code ${json.code}：${json.message ?? json.msg ?? ''}`.slice(0, 300)
    saveDraft(draft)
    appendAudit({ event: 'publish_failed', id, error: draft.lastError })
    throw new Error(`B 站拒绝发布：${draft.lastError}`)
  }
  const remoteId = String(json.data?.dyn_id_str ?? json.data?.dyn_id ?? '')
  if (!remoteId) {
    draft.status = 'unknown'
    draft.lastError = '接口返回成功但没有动态编号，无法确认是否已发布。'
    saveDraft(draft)
    appendAudit({ event: 'publish_result_unknown', id, error: draft.lastError })
    throw new Error(draft.lastError)
  }
  draft.status = 'published'
  draft.publishedAt = nowIso()
  draft.remoteId = remoteId
  draft.url = `https://t.bilibili.com/${remoteId}`
  draft.lastError = null
  saveDraft(draft)
  appendAudit({ event: 'published', id, remoteId, accountMid: account.mid, accountName: account.uname, userAuthorization: draft.userAuthorization })
  return { ok: true, id, remoteId, url: draft.url, account: { uname: account.uname, mid: account.mid } }
}

function printDraft(draft) {
  console.log(`${draft.id} [${draft.status}] ${draft.title ?? ''}`)
  console.log(`创建：${draft.createdAt}；图片：${draft.images?.length ?? 0} 张；字数：${[...String(draft.text ?? '')].length}`)
  if (draft.url) console.log(`地址：${draft.url}`)
  if (draft.lastError) console.log(`上次错误：${draft.lastError}`)
  console.log('--- 正文 ---')
  console.log(draft.text)
}

function help() {
  console.log(`攒股收息日记 · B 站运营工具

用法：
  node bili-diary.mjs login [--timeout 240]
  node bili-diary.mjs status
  node bili-diary.mjs draft --id <编号> [--title <内部标题>] --text-file <正文文件> [--image <图片> ...]
  node bili-diary.mjs list
  node bili-diary.mjs show <编号>
  node bili-diary.mjs publish <编号> --user-authorization "<用户明确要求发布的原话>" [--dry-run]

规则：draft/list/show/status 不碰线上；只有用户明确说“发”之后，才可运行 publish。
本工具没有定时发布、自动发现热点或自动开工的入口。`)
}

async function main() {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    options: {
      id: { type: 'string' },
      title: { type: 'string' },
      text: { type: 'string' },
      'text-file': { type: 'string' },
      image: { type: 'string', multiple: true },
      replace: { type: 'boolean', default: false },
      authorization: { type: 'string' },
      'user-authorization': { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      timeout: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  })
  const command = positionals[0]
  if (!command || values.help) return help()
  const paths = getPaths()

  if (command === 'login') {
    mkdirSync(paths.root, { recursive: true })
    mkdirSync(dirname(paths.cookies), { recursive: true })
    const result = spawnSync(
      process.env.PYTHON?.trim() || 'python',
      [LOGIN_SCRIPT, '--qr', paths.loginQr, '--cookies', paths.cookies, '--state', paths.loginState, '--timeout', values.timeout ?? '240'],
      { stdio: 'inherit' },
    )
    if (result.error) throw result.error
    if (result.status !== 0) process.exitCode = result.status ?? 1
    return
  }
  if (command === 'status') {
    const account = await fetchAccount()
    const settings = loadSettings()
    const status = { loggedIn: true, account, expectedAccountName: settings.accountName, accountMatches: !publicAccountMismatch(account, settings), autoPublish: settings.autoPublish, scheduledPublishing: settings.scheduledPublishing }
    if (values.json) console.log(JSON.stringify(status, null, 2))
    else {
      console.log(`已登录：${account.uname}（UID ${account.mid}，等级 ${account.level ?? '未知'}）`)
      console.log(`账号名匹配「${settings.accountName}」：${status.accountMatches ? '是' : '否，发布将被拒绝'}`)
      console.log('自动发布：关闭；定时发布：未配置。只有你明确要求发帖时才会调用发布。')
    }
    return
  }
  if (command === 'draft') {
    const id = values.id ?? positionals[1]
    if (values.text !== undefined && values['text-file'] !== undefined) throw new Error('--text 和 --text-file 只能选一个。')
    let text = values.text
    if (values['text-file']) text = readFileSync(resolve(values['text-file']), 'utf8')
    if (text === undefined) throw new Error('写草稿需要 --text 或 --text-file。')
    const draft = createDraft({ id, title: values.title, text, imagePaths: values.image ?? [], replace: values.replace })
    printDraft(draft)
    return
  }
  if (command === 'list') {
    const drafts = listDrafts()
    if (values.json) return console.log(JSON.stringify(drafts, null, 2))
    if (!drafts.length) return console.log('还没有草稿。')
    for (const d of drafts) console.log(`${d.id} | ${d.status} | ${d.characters} 字 | ${d.images} 图 | ${d.title ?? ''}`)
    return
  }
  if (command === 'show') {
    const id = positionals[1] ?? values.id
    const draft = loadDraft(id)
    if (values.json) return console.log(JSON.stringify(draft, null, 2))
    return printDraft(draft)
  }
  if (command === 'publish') {
    const id = positionals[1] ?? values.id
    const result = await publishDraft(id, {
      userAuthorization: values['user-authorization'] ?? values.authorization ?? '',
      dryRun: values['dry-run'],
    })
    console.log(JSON.stringify(result, null, 2))
    return
  }
  throw new Error(`未知命令：${command}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`错误：${error.message}`)
    process.exitCode = 1
  })
}
