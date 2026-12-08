/** 更新分发仓库：安装包通过 GitHub Releases 附件发布 */
export const UPDATE_REPO = 'xiaokai169/requirements_analysis'

/** 一次检查更新的结果 */
export interface UpdateInfo {
  currentVersion: string
  latestVersion: string
  hasUpdate: boolean
  /** 更新说明（Release notes） */
  notes: string
  publishedAt?: string
  assetName?: string
  assetSize?: number
  downloadUrl?: string
  releaseUrl?: string
}

export interface UpdateCheckResult {
  ok: boolean
  info?: UpdateInfo
  error?: string
}

export interface UpdateActionResult {
  ok: boolean
  error?: string
}

/** 下载过程的流式事件 */
export type UpdateEvent =
  | { type: 'progress'; received: number; total: number }
  | { type: 'done'; filePath: string }
  | { type: 'error'; message: string }

/** 版本号比较：忽略 v 前缀，按数字段逐位比较，返回 1 / 0 / -1 */
export function compareVersions(a: string, b: string): number {
  const parse = (value: string): number[] =>
    value
      .replace(/^v/i, '')
      .split(/[.-]/)
      .map((part) => Number.parseInt(part, 10))
      .map((num) => (Number.isFinite(num) ? num : 0))

  const left = parse(a)
  const right = parse(b)
  const length = Math.max(left.length, right.length)
  for (let index = 0; index < length; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0)
    if (diff !== 0) return diff > 0 ? 1 : -1
  }
  return 0
}
