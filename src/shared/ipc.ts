import type { AppInfo, AppSettings, HistorySummary } from './settings'
import type {
  AnalysisRecord,
  AnalysisStreamEvent,
  ChatRequest,
  ChatStreamEvent,
  PrototypeActionResult,
  ReferenceFile,
  RequirementAnalysis,
  RequirementInput
} from './requirement/types'
import type {
  AIConfigState,
  ProviderSavePayload,
  ProviderTestResult,
  UsageRecord
} from './ai/providers'
import type { UpdateCheckResult, UpdateActionResult, UpdateEvent } from './update'

/** IPC 通道常量：集中登记，避免拼写错误 */
export const IPC = {
  // 应用
  appInfo: 'app:info',
  settingsGet: 'app:settings-get',
  settingsUpdate: 'app:settings-update',
  appOpenPath: 'app:open-path',
  copyText: 'system:copy-text',
  appSetZoom: 'app:set-zoom',
  // 窗口
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowClose: 'window:close',
  windowIsMaximized: 'window:is-maximized',
  windowMaximizedChanged: 'window:maximized-changed',
  // AI 配置
  aiConfigGet: 'ai-config:get',
  aiProviderSave: 'ai-config:save-provider',
  aiProviderRemove: 'ai-config:remove-provider',
  aiProviderSetDefault: 'ai-config:set-default',
  aiProviderTest: 'ai-config:test',
  aiProviderTestDraft: 'ai-config:test-draft',
  aiProviderFetchModels: 'ai-config:fetch-models',
  aiUsageList: 'ai-config:usage',
  // 需求分析
  analyze: 'requirement:analyze',
  analyzeCancel: 'requirement:cancel',
  analyzeEvent: 'requirement:event',
  analysisUpdate: 'requirement:update',
  chat: 'requirement:chat',
  chatCancel: 'requirement:chat-cancel',
  chatEvent: 'requirement:chat-event',
  chatRevisionApply: 'requirement:apply-revision',
  chatRevisionDiscard: 'requirement:discard-revision',
  // 已有项目
  projectPickDirectory: 'project:pick-directory',
  // 参考文件
  referencePickFiles: 'reference:pick-files',
  // 原型说明
  prototypeGenerate: 'prototype:generate',
  // HTML 原型
  prototypeGenerateHtml: 'prototype:generate-html',
  prototypeOpenHtml: 'prototype:open-html',
  // 应用更新
  updateCheck: 'update:check',
  updateDownload: 'update:download',
  updateInstall: 'update:install',
  updateEvent: 'update:event',
  // 历史记录
  historyList: 'history:list',
  historyGet: 'history:get',
  historyRemove: 'history:remove',
  historyClear: 'history:clear',
  // 导出
  exportFile: 'export:file'
} as const

export interface ExportFileFilter {
  name: string
  extensions: string[]
}

/** 预加载暴露给渲染进程的 API 契约 */
export interface RequirementAgentApi {
  app: {
    getInfo(): Promise<AppInfo>
    getSettings(): Promise<AppSettings>
    updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>
    openPath(path: string): Promise<void>
    copyText(text: string): Promise<void>
    /** 设置界面缩放比例，1 表示 100% */
    setZoom(scale: number): void
  }
  window: {
    minimize(): void
    toggleMaximize(): void
    close(): void
    isMaximized(): Promise<boolean>
    onMaximizedChanged(cb: (maximized: boolean) => void): () => void
  }
  aiConfig: {
    get(): Promise<AIConfigState>
    saveProvider(payload: ProviderSavePayload): Promise<AIConfigState>
    removeProvider(id: string): Promise<AIConfigState>
    setDefault(id: string): Promise<AIConfigState>
    test(id: string): Promise<ProviderTestResult>
    testDraft(payload: ProviderSavePayload): Promise<ProviderTestResult>
    fetchModels(id: string): Promise<{ models: string[]; error?: string }>
    usage(): Promise<UsageRecord[]>
  }
  requirement: {
    analyze(input: RequirementInput, requestId: string): Promise<{ started: boolean; error?: string }>
    cancel(requestId: string): void
    onEvent(cb: (event: AnalysisStreamEvent) => void): () => void
    chat(request: ChatRequest, requestId: string): Promise<{ started: boolean; error?: string }>
    cancelChat(requestId: string): void
    onChatEvent(cb: (event: ChatStreamEvent) => void): () => void
    /** 确认对话里的一轮改动，写入文档 */
    applyChatRevision(
      recordId: string,
      messageId: string
    ): Promise<{ ok: boolean; record?: AnalysisRecord; error?: string }>
    /** 放弃对话里的一轮改动，文档保持不变 */
    discardChatRevision(
      recordId: string,
      messageId: string
    ): Promise<{ ok: boolean; record?: AnalysisRecord; error?: string }>
    /** 生成页面说明型原型，返回更新后的记录 */
    generatePrototype(recordId: string): Promise<{ ok: boolean; record?: AnalysisRecord; error?: string }>
    /** 生成单文件 HTML 原型，返回文件路径 */
    generatePrototypeHtml(
      recordId: string
    ): Promise<PrototypeActionResult & { record?: AnalysisRecord }>
    /** 用默认浏览器打开 HTML 原型 */
    openPrototypeHtml(recordId: string): Promise<PrototypeActionResult>
    /** 手动调整分析内容，保存后重新校验并重渲染文档 */
    updateAnalysis(
      recordId: string,
      analysis: RequirementAnalysis
    ): Promise<{ ok: boolean; record?: AnalysisRecord; error?: string }>
  }
  project: {
    pickDirectory(): Promise<string | null>
  }
  reference: {
    /** 选择参考文件，返回文件元数据（内容在分析时才读取） */
    pickFiles(): Promise<ReferenceFile[]>
  }
  history: {
    list(): Promise<HistorySummary[]>
    get(id: string): Promise<AnalysisRecord | null>
    remove(id: string): Promise<void>
    clear(): Promise<void>
  }
  export: {
    text(content: string, defaultName: string, filters: ExportFileFilter[]): Promise<{ path: string } | null>
  }
  update: {
    /** 检查 GitHub Releases 是否有新版本 */
    check(): Promise<UpdateCheckResult>
    /** 下载最新安装包 */
    download(): Promise<UpdateActionResult>
    /** 退出应用并启动安装程序 */
    install(): Promise<UpdateActionResult>
    onEvent(cb: (event: UpdateEvent) => void): () => void
  }
}

export type { AnalysisRecord, AnalysisStreamEvent, HistorySummary }
