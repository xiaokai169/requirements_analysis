import type { Depth } from './requirement/types'

export type ThemeMode = 'dark' | 'light' | 'system'

export interface AppSettings {
  theme: ThemeMode
  language: 'zh-CN' | 'en-US'
  /** 默认分析深度 */
  defaultDepth: Depth
  /** 是否在生成后自动复制 Markdown */
  autoCopyMarkdown: boolean
  /** 附加到提示词的分析偏好，如“面向 C 端，关注转化” */
  analysisPreference: string
  /** 界面缩放比例：1 = 100%，默认放大到 115% 便于阅读 */
  uiScale: number
  windowBounds?: { x?: number; y?: number; width: number; height: number; maximized?: boolean }
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  language: 'zh-CN',
  defaultDepth: 'standard',
  autoCopyMarkdown: false,
  analysisPreference: '优先暴露商业目标与验收口径的不一致；任务拆解到可独立估时的粒度。',
  uiScale: 1.15,
  windowBounds: { width: 1440, height: 900 }
}

export interface AppInfo {
  name: string
  version: string
  platform: string
  userDataPath: string
  isDev: boolean
}

export interface HistorySummary {
  id: string
  createdAt: string
  title: string
  requirementType?: string
  depth: Depth
  status: 'ok' | 'insufficient'
  issueCount: number
  errorCount: number
}
