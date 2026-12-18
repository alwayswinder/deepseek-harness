import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'

import {
  buildDynamicPayload,
  createDraft,
  fetchAccount,
  getPaths,
  listDrafts,
  loadDraft,
  loadSettings,
  parseNetscapeCookies,
  publishDraft,
} from './bili-diary.mjs'

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

function useTemporaryHome(t) {
  const root = mkdtempSync(join(tmpdir(), 'bili-diary-test-'))
  const old = process.env.DSH_HOME
  process.env.DSH_HOME = root
  t.after(() => {
    if (old === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = old
    rmSync(root, { recursive: true, force: true })
  })
  return root
}

function writeFakeCookies() {
  const path = getPaths().cookies
  mkdirSync(dirname(path), { recursive: true })
  const expires = Math.floor(Date.now() / 1000) + 3600
  writeFileSync(
    path,
    [
      '# Netscape HTTP Cookie File',
      `.bilibili.com\tTRUE\t/\tTRUE\t${expires}\tSESSDATA\tfake-session-value`,
      `.bilibili.com\tTRUE\t/\tTRUE\t${expires}\tbili_jct\tfake-csrf`,
      `.bilibili.com\tTRUE\t/\tTRUE\t${expires}\tDedeUserID\t12345`,
      '',
    ].join('\n'),
  )
}

function responseJson(value) {
  return new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } })
}

test('解析 Netscape cookies，跳过过期项且不把值写进结果键名', () => {
  const future = Math.floor(Date.now() / 1000) + 3600
  const past = Math.floor(Date.now() / 1000) - 3600
  const jar = parseNetscapeCookies(
    [
      '# comment',
      `.bilibili.com\tTRUE\t/\tTRUE\t${future}\tSESSDATA\tabc%2Cdef`,
      `#HttpOnly_.bilibili.com\tTRUE\t/\tTRUE\t${future}\tbili_jct\ttoken`,
      `.bilibili.com\tTRUE\t/\tTRUE\t${past}\tOLD\tstale`,
      `.example.com\tTRUE\t/\tTRUE\t${future}\tOTHER\tignored`,
    ].join('\n'),
  )
  assert.equal(jar.get('SESSDATA').value, 'abc%2Cdef')
  assert.equal(jar.get('bili_jct').value, 'token')
  assert.equal(jar.has('OLD'), false)
  assert.equal(jar.has('OTHER'), false)
})

test('纯文本与图文动态的请求体', () => {
  const textOnly = buildDynamicPayload({ text: '攒股收息日记', mid: 42, nowMs: 1700000000000, nonce: 7 })
  assert.equal(textOnly.dyn_req.scene, 1)
  assert.equal(textOnly.dyn_req.pics, undefined)
  assert.equal(textOnly.dyn_req.upload_id, '42_1700000000_0007')
  assert.deepEqual(textOnly.dyn_req.content.contents, [{ raw_text: '攒股收息日记', type: 1, biz_id: '' }])
  const withImage = buildDynamicPayload({
    text: '图文',
    mid: 42,
    nowMs: 1700000000000,
    nonce: 8,
    pics: [{ img_src: 'https://i0.hdslb.com/a.png', img_width: 100, img_height: 50, img_size: 1 }],
  })
  assert.equal(withImage.dyn_req.scene, 2)
  assert.equal(withImage.dyn_req.pics.length, 1)
})

test('草稿只写本机：复制图片、不改线上；没有授权时拒绝发布', async (t) => {
  useTemporaryHome(t)
  const source = join(tmpdir(), `bili-diary-fixture-${process.pid}.png`)
  writeFileSync(source, Buffer.from(PNG_BASE64, 'base64'))
  t.after(() => rmSync(source, { force: true }))
  const draft = createDraft({
    id: '2026-12-17-day-1',
    title: '测试草稿',
    text: ' 第一行\r\n\r\n第二行  ',
    imagePaths: [source],
  })
  assert.equal(draft.status, 'draft')
  assert.equal(draft.text, '第一行\n\n第二行')
  assert.equal(draft.images.length, 1)
  const folder = join(getPaths().draftsDir, '2026-12-17-day-1')
  assert.equal(existsSync(join(folder, draft.images[0])), true)
  assert.equal(listDrafts().length, 1)
  assert.equal(loadDraft(draft.id).title, '测试草稿')
  assert.equal(existsSync(getPaths().cookies), false)

  let networkCalls = 0
  const neverFetch = async () => {
    networkCalls += 1
    throw new Error('不应该联网')
  }
  await assert.rejects(
    () => publishDraft(draft.id, { userAuthorization: '  ', fetchImpl: neverFetch }),
    /拒绝发布/,
  )
  assert.equal(networkCalls, 0)
  assert.equal(loadDraft(draft.id).status, 'draft')
})

test('账号不匹配时拒绝发布；账号匹配时模拟上传和发布成功', async (t) => {
  useTemporaryHome(t)
  const settings = loadSettings()
  writeFakeCookies()
  const draft = createDraft({ id: '2026-12-17-day-2', text: '今天的收息记录。' })

  let mismatchPostCount = 0
  const mismatchFetch = async (url) => {
    if (url.endsWith('/x/web-interface/nav')) {
      return responseJson({ code: 0, data: { isLogin: true, mid: 1, uname: '别的账号', level_info: { current_level: 3 } } })
    }
    mismatchPostCount += 1
    throw new Error('不应该发帖')
  }
  await assert.rejects(
    () => publishDraft(draft.id, { userAuthorization: '用户说发吧', fetchImpl: mismatchFetch }),
    /不是配置的/,
  )
  assert.equal(mismatchPostCount, 0)
  assert.equal(loadDraft(draft.id).status, 'draft')

  let sentBody
  let sentUrl
  const successfulFetch = async (url, init) => {
    if (url.endsWith('/x/web-interface/nav')) {
      return responseJson({ code: 0, data: { isLogin: true, mid: 12345, uname: settings.accountName, level_info: { current_level: 2 } } })
    }
    if (url.includes('/create/dyn')) {
      sentUrl = url
      sentBody = JSON.parse(init.body)
      return responseJson({ code: 0, data: { dyn_id_str: '987654321' } })
    }
    throw new Error(`未预期请求 ${url}`)
  }
  const result = await publishDraft(draft.id, { userAuthorization: '用户明确说：发吧', fetchImpl: successfulFetch })
  assert.equal(result.ok, true)
  assert.equal(result.remoteId, '987654321')
  assert.equal(sentUrl.includes('csrf=fake-csrf'), true)
  assert.equal(sentBody.dyn_req.scene, 1)
  assert.equal(sentBody.dyn_req.content.contents[0].raw_text, '今天的收息记录。')
  const saved = loadDraft(draft.id)
  assert.equal(saved.status, 'published')
  assert.equal(saved.remoteId, '987654321')
  assert.equal(saved.url, 'https://t.bilibili.com/987654321')
  const audit = readFileSync(getPaths().audit, 'utf8')
  assert.equal(audit.includes('fake-session-value'), false)
  assert.equal(audit.includes('"event":"published"'), true)
  await assert.rejects(
    () => publishDraft(draft.id, { userAuthorization: '用户又说发吧', fetchImpl: successfulFetch }),
    /当前状态为 published/,
  )
})

test('只有占位图地址的 dry-run 也不调用发布接口，且不改变草稿状态', async (t) => {
  useTemporaryHome(t)
  const settings = loadSettings()
  writeFakeCookies()
  const draft = createDraft({ id: '2026-12-17-day-3', text: '预览用草稿' })
  let calls = 0
  const dryFetch = async (url) => {
    calls += 1
    assert.equal(url.endsWith('/x/web-interface/nav'), true)
    return responseJson({ code: 0, data: { isLogin: true, mid: 12345, uname: settings.accountName } })
  }
  const result = await publishDraft(draft.id, { userAuthorization: '仅预览', dryRun: true, fetchImpl: dryFetch })
  assert.equal(result.dryRun, true)
  assert.equal(calls, 1)
  assert.equal(loadDraft(draft.id).status, 'draft')
  const account = await fetchAccount({ cookies: parseNetscapeCookies(readFileSync(getPaths().cookies, 'utf8')), fetchImpl: dryFetch })
  assert.equal(account.mid, 12345)
})
