import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateActionResult, UpdateCheckResult, UpdateEvent, UpdateInfo } from '@shared/update'
import { compareVersions, UPDATE_REPO } from '@shared/update'

/**
 * 应用更新：基于 electron-updater 读取 GitHub Release 中的 latest.yml，
 * 由它负责版本比对、增量下载与 SHA512 校验，比自研下载更稳。
 */

autoUpdater.autoDownload = false
autoUpdater.autoInstallOnAppQuit = false
autoUpdater.allowDowngrade = false
autoUpdater.allowPrerelease = false

/** 是否已经下载完成，只有完成状态才允许安装 */
let downloaded = false

/** 检查 GitHub Release 上的最新版本 */
export async function checkForUpdate(): Promise<UpdateCheckResult> {
  const currentVersion = app.getVersion()

  // 开发模式没有 app-update.yml，直接跳过，避免抛错
  if (!app.isPackaged) {
    return {
      ok: true,
      info: {
        currentVersion,
        latestVersion: currentVersion,
        hasUpdate: false,
        notes: '开发模式不检查更新，安装打包版本后生效'
      }
    }
  }

  try {
    const result = await autoUpdater.checkForUpdates()
    if (!result) {
      return {
        ok: true,
        info: { currentVersion, latestVersion: currentVersion, hasUpdate: false, notes: '当前已是最新版本' }
      }
    }

    const detail = result.updateInfo
    const file = detail.files?.[0]
    const notes =
      typeof detail.releaseNotes === 'string'
        ? detail.releaseNotes
        : Array.isArray(detail.releaseNotes)
          ? detail.releaseNotes.map((item) => `【${item.version}】\n${item.note ?? ''}`).join('\n\n')
          : ''

    const info: UpdateInfo = {
      currentVersion,
      latestVersion: detail.version,
      hasUpdate: compareVersions(detail.version, currentVersion) > 0,
      notes,
      publishedAt: detail.releaseDate,
      assetName: file?.url,
      assetSize: file?.size,
      releaseUrl: `https://github.com/${UPDATE_REPO}/releases/tag/v${detail.version}`
    }
    return { ok: true, info }
  } catch (error) {
    return { ok: false, error: `检查更新失败：${(error as Error).message}` }
  }
}

/** 下载最新版本，通过 onEvent 回报进度 */
export async function downloadUpdate(
  onEvent: (event: UpdateEvent) => void
): Promise<UpdateActionResult> {
  if (!app.isPackaged) return { ok: false, error: '开发模式不支持下载更新' }

  const onProgress = (progress: { transferred: number; total: number }): void => {
    onEvent({ type: 'progress', received: progress.transferred, total: progress.total })
  }
  autoUpdater.on('download-progress', onProgress)

  try {
    await autoUpdater.downloadUpdate()
    downloaded = true
    onEvent({ type: 'done', filePath: '' })
    return { ok: true }
  } catch (error) {
    const message = error instanceof Error ? error.message : '下载更新失败'
    onEvent({ type: 'error', message })
    return { ok: false, error: message }
  } finally {
    autoUpdater.removeListener('download-progress', onProgress)
  }
}

/** 退出应用并安装已下载的版本 */
export function installUpdate(): UpdateActionResult {
  if (!app.isPackaged) return { ok: false, error: '开发模式不支持安装更新' }
  if (!downloaded) return { ok: false, error: '还没有下载完成的更新' }

  // 放到下一个事件循环，避免阻塞当前 IPC 响应
  setImmediate(() => autoUpdater.quitAndInstall(false, true))
  return { ok: true }
}
