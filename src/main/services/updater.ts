import { app, net } from 'electron'
import { createWriteStream } from 'node:fs'
import { mkdir, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { spawn } from 'node:child_process'
import type { UpdateActionResult, UpdateCheckResult, UpdateEvent, UpdateInfo } from '@shared/update'
import { compareVersions, UPDATE_REPO } from '@shared/update'

/** 已下载待安装的安装包 */
let pendingInstall: { version: string; filePath: string } | null = null

/** 只允许从 GitHub 域名下载，避免被伪造的接口地址利用 */
function isTrustedUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'github.com' ||
        parsed.hostname.endsWith('.github.com') ||
        parsed.hostname === 'objects.githubusercontent.com')
    )
  } catch {
    return false
  }
}

/** 检查 GitHub Releases 上的最新版本 */
export async function checkForUpdate(): Promise<UpdateCheckResult> {
  const currentVersion = app.getVersion()
  try {
    const response = await net.fetch(
      `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`,
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'RequirementTranslator'
        }
      }
    )

    if (response.status === 404) {
      return {
        ok: true,
        info: {
          currentVersion,
          latestVersion: currentVersion,
          hasUpdate: false,
          notes: '仓库还没有发布过版本'
        }
      }
    }
    if (!response.ok) {
      return { ok: false, error: `检查更新失败（HTTP ${response.status}）` }
    }

    const data = (await response.json()) as {
      tag_name?: string
      name?: string
      body?: string
      html_url?: string
      published_at?: string
      assets?: Array<{ name: string; size: number; browser_download_url: string }>
    }

    const latestVersion = String(data.tag_name ?? '').replace(/^v/i, '')
    const assets = data.assets ?? []
    const asset =
      assets.find((item) => /\.exe$/i.test(item.name)) ??
      assets.find((item) => /\.(msi|dmg|zip)$/i.test(item.name)) ??
      assets[0]

    const info: UpdateInfo = {
      currentVersion,
      latestVersion: latestVersion || currentVersion,
      hasUpdate: latestVersion ? compareVersions(latestVersion, currentVersion) > 0 : false,
      notes: String(data.body ?? '').slice(0, 4000),
      publishedAt: data.published_at,
      assetName: asset?.name,
      assetSize: asset?.size,
      downloadUrl: asset?.browser_download_url,
      releaseUrl: data.html_url
    }
    return { ok: true, info }
  } catch (error) {
    return { ok: false, error: `检查更新失败：${(error as Error).message}` }
  }
}

/** 下载最新安装包到用户数据目录，通过 onEvent 回报进度 */
export async function downloadUpdate(
  onEvent: (event: UpdateEvent) => void
): Promise<UpdateActionResult> {
  const check = await checkForUpdate()
  if (!check.ok) return { ok: false, error: check.error }
  if (!check.info?.hasUpdate) return { ok: false, error: '当前已是最新版本' }
  if (!check.info.downloadUrl || !isTrustedUrl(check.info.downloadUrl)) {
    return { ok: false, error: '该版本没有可用的下载地址' }
  }

  const dir = join(app.getPath('userData'), 'updates')
  await mkdir(dir, { recursive: true })
  const fileName = basename(check.info.assetName ?? `RequirementTranslator-${check.info.latestVersion}.exe`)
  const filePath = join(dir, fileName)
  await rm(filePath, { force: true })

  try {
    const response = await net.fetch(check.info.downloadUrl)
    if (!response.ok || !response.body) {
      return { ok: false, error: `下载失败（HTTP ${response.status}）` }
    }

    const total = Number(response.headers.get('content-length') ?? check.info.assetSize ?? 0)
    const reader = response.body.getReader()
    const file = createWriteStream(filePath)
    let received = 0

    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value) continue
        file.write(Buffer.from(value))
        received += value.length
        onEvent({ type: 'progress', received, total })
      }
    } finally {
      await new Promise<void>((resolve, reject) => {
        file.end((error?: Error | null) => (error ? reject(error) : resolve()))
      })
    }

    const info = await stat(filePath)
    if (info.size < 1024 * 1024) {
      return { ok: false, error: '下载的安装包异常，请重试' }
    }

    pendingInstall = { version: check.info.latestVersion, filePath }
    onEvent({ type: 'done', filePath })
    return { ok: true }
  } catch (error) {
    onEvent({ type: 'error', message: (error as Error).message })
    return { ok: false, error: `下载失败：${(error as Error).message}` }
  }
}

/** 启动安装程序并退出当前应用，让 NSIS 完成覆盖安装 */
export function installUpdate(): UpdateActionResult {
  if (!pendingInstall) return { ok: false, error: '还没有下载完成的安装包' }

  try {
    const child = spawn(pendingInstall.filePath, [], { detached: true, stdio: 'ignore' })
    child.unref()
    // 留一点时间让安装器启动，再退出，避免文件被占用
    setTimeout(() => app.quit(), 800)
    return { ok: true }
  } catch (error) {
    return { ok: false, error: `启动安装程序失败：${(error as Error).message}` }
  }
}
