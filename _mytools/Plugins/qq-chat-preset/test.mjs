import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, internals, PRESET_ID } from './index.js'

const qqDir = mkdtempSync(join(tmpdir(), 'qq-chat-preset-qq-'))
const otherDir = mkdtempSync(join(tmpdir(), 'qq-chat-preset-other-'))
process.on('exit', () => {
  rmSync(qqDir, { recursive: true, force: true })
  rmSync(otherDir, { recursive: true, force: true })
})

function fixture(options = {}) {
  const calls = []
  const original = async function create(request) {
    calls.push(request)
    return { sessionId: request.sessionId ?? 'minted', agentPreset: request.agentPreset }
  }
  const controller = { create: original }
  const workspaces = new Map([
    ['qq-workspace', { id: 'qq-workspace', path: qqDir, title: 'QQ 会话' }],
    ['other-workspace', { id: 'other-workspace', path: otherDir, title: 'other' }],
  ])
  const cleanups = []
  const ctx = {
    sessionController: controller,
    workspaceRegistry: { get: id => workspaces.get(id) },
    get(name) {
      if (name === 'qqChannel') {
        return options.runtime === false
          ? undefined
          : { status: async () => ({ workspace: options.runtimeWorkspace ?? qqDir }) }
      }
      return undefined
    },
    logger: { info() {}, warn() {} },
    effect(fn) { cleanups.push(fn()) },
  }
  apply(ctx)
  return { controller, calls, original, cleanups }
}

test('QQ 工作区的新会话显式使用 qq-chat', async () => {
  const { controller, calls } = fixture()
  const result = await controller.create({ sessionId: 's1', workspaceId: 'qq-workspace' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].agentPreset, PRESET_ID)
  assert.equal(result.agentPreset, PRESET_ID)
})

test('QQ 工作区的 cwd 创建路径同样生效，并覆盖继承来的旧预设', async () => {
  const { controller, calls } = fixture()
  await controller.create({ sessionId: 's2', cwd: qqDir, agentPreset: 'standard' })
  assert.equal(calls[0].agentPreset, PRESET_ID)
})

test('其他工作区与目录保持原样', async () => {
  const { controller, calls } = fixture()
  const a = { sessionId: 's3', workspaceId: 'other-workspace' }
  const b = { sessionId: 's4', cwd: otherDir, agentPreset: 'standard' }
  await controller.create(a)
  await controller.create(b)
  assert.deepEqual(calls, [a, b])
})

test('卸载时恢复原始 create', async () => {
  const { controller, cleanups, original } = fixture()
  assert.notEqual(controller.create, original)
  for (const cleanup of cleanups) cleanup()
  assert.equal(controller.create, original)
})

test('运行时状态拿不到时按 DSH_HOME 的 QQ 设置识别目录', async () => {
  const home = mkdtempSync(join(tmpdir(), 'qq-chat-preset-home-'))
  const oldHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    mkdirSync(join(home, 'qq'), { recursive: true })
    writeFileSync(join(home, 'qq', 'state.json'), JSON.stringify({ settings: { workspacePath: qqDir } }))
    const resolved = await internals.qqWorkspacePath({
      get(name) { return name === 'qqChannel' ? { status: async () => { throw new Error('offline') } } : undefined },
    })
    assert.equal(resolved, qqDir)
    assert.equal(internals.pathKey(qqDir), internals.pathKey(qqDir.toUpperCase()))
  } finally {
    if (oldHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = oldHome
    rmSync(home, { recursive: true, force: true })
  }
})
