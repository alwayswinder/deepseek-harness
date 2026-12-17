/**
 * QQ 渠道专用预设的路由：所有创建在 QQ 工作区里的新会话，都显式选用 qq-chat。
 *
 * 第三方 dsh-qq-plugin 创建会话时没有传 agentPreset，定时任务也会沿用创建者
 * 当时的预设。这里只包一层 sessionController.create，按会话目录识别 QQ 工作区；
 * 不修改第三方插件，也不改变其他工作区的默认 standard 预设。
 */

import { randomUUID } from 'node:crypto'
import { readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'

export const name = 'qq-chat-preset'
export const inject = ['sessionController', 'workspaceRegistry']
export const PRESET_ID = 'qq-chat'

/** 与 QQ 插件相同：优先 homePaths 服务，再 DSH_HOME，最后 ~/.dsh。 */
function dshHome(ctx) {
  try {
    const fromService = ctx.get?.('homePaths')?.home
    if (typeof fromService === 'string' && fromService.trim() !== '') return fromService.trim()
  } catch {
    // 可选服务缺失或尚未就绪时走环境变量回退。
  }
  const fromEnv = process.env.DSH_HOME
  if (typeof fromEnv === 'string' && fromEnv.trim() !== '') return fromEnv.trim()
  return join(homedir(), '.dsh')
}

/** QQ 运行中的真实工作区优先；读不到时按它保存的设置和默认值推断。 */
async function qqWorkspacePath(ctx) {
  try {
    const runtime = ctx.get?.('qqChannel')
    if (runtime !== undefined && typeof runtime.status === 'function') {
      const status = await runtime.status()
      if (typeof status?.workspace === 'string' && status.workspace.trim() !== '') return status.workspace.trim()
    }
  } catch {
    // status 只是首选来源；插件尚未启动时继续读持久化设置。
  }

  const home = dshHome(ctx)
  try {
    const state = JSON.parse(readFileSync(join(home, 'qq', 'state.json'), 'utf8'))
    const configured = state?.settings?.workspacePath
    if (typeof configured === 'string' && configured.trim() !== '' && isAbsolute(configured.trim())) {
      return configured.trim()
    }
  } catch {
    // 没装、没启动过或状态暂不可读时，QQ 使用的就是默认目录。
  }
  return join(home, 'dsh_qq')
}

/** 真实路径比较，Windows 下盘符和目录大小写不敏感。 */
function pathKey(value) {
  let normalized = resolve(value)
  try {
    normalized = realpathSync.native(normalized)
  } catch {
    // 目录可能尚未创建；解析后的绝对路径仍可比较。
  }
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

/** 请求最终落在哪个目录：workspaceId 以工作区登记的真实路径为准。 */
function requestWorkspacePath(ctx, request) {
  if (typeof request.workspaceId === 'string') {
    const workspace = ctx.workspaceRegistry.get(request.workspaceId)
    if (workspace !== undefined) return workspace.path
  }
  return typeof request.cwd === 'string' ? request.cwd : undefined
}

/**
 * 包一层控制器；只改有效目录等于 QQ 工作区的创建请求。
 * @param {import('@deepseek-ai/cordis').Context} ctx Host 上下文。
 */
export function apply(ctx) {
  const controller = ctx.sessionController
  if (controller === undefined || typeof controller.create !== 'function') return

  const statusFile = join(dshHome(ctx), 'qq-chat-preset.status.json')
  const loadToken = randomUUID()
  const original = controller.create
  const wrapped = async function createWithQqPreset(request) {
    let next = request
    try {
      if (request !== null && typeof request === 'object') {
        const targetPath = requestWorkspacePath(ctx, request)
        if (targetPath !== undefined) {
          const qqPath = await qqWorkspacePath(ctx)
          if (pathKey(targetPath) === pathKey(qqPath) && request.agentPreset !== PRESET_ID) {
            next = { ...request, agentPreset: PRESET_ID }
            ctx.logger?.info?.(`qq-chat-preset: ${String(request.sessionId ?? '(minted)')} → ${PRESET_ID}`)
          }
        }
      }
    } catch (error) {
      ctx.logger?.warn?.(`qq-chat-preset: preset lookup failed: ${String(error)}`)
    }
    return Reflect.apply(original, this, [next])
  }

  ctx.effect(() => {
    controller.create = wrapped
    try {
      writeFileSync(statusFile, `${JSON.stringify({
        loadedAt: new Date().toISOString(),
        pid: process.pid,
        presetId: PRESET_ID,
        target: 'QQ workspace → qq-chat',
        loadToken,
      }, null, 2)}\n`, 'utf8')
    } catch (error) {
      ctx.logger?.warn?.(`qq-chat-preset: cannot write status: ${String(error)}`)
    }
    return () => {
      if (controller.create === wrapped) controller.create = original
      try {
        if (JSON.parse(readFileSync(statusFile, 'utf8')).loadToken === loadToken) unlinkSync(statusFile)
      } catch {
        // 状态文件已消失或被下一次加载覆盖时无需清理。
      }
    }
  }, 'qq-chat-preset: route QQ workspace sessions')
}

export const internals = { dshHome, qqWorkspacePath, pathKey, requestWorkspacePath }
