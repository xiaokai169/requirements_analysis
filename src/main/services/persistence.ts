import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DEFAULT_SETTINGS, type AppSettings } from '@shared/settings'
import type { ProviderConfig, UsageRecord } from '@shared/ai/providers'
import type { AnalysisRecord } from '@shared/requirement/types'

/** 主进程侧持久化的供应商结构：Key 以密文形式保存 */
export interface StoredProvider extends Omit<ProviderConfig, 'hasApiKey' | 'apiKeyHint'> {
  apiKeyCipher?: string
  keyHint?: string
}

export interface AIConfigFile {
  providers: StoredProvider[]
  defaultProviderId?: string
}

export interface HistoryFile {
  items: AnalysisRecord[]
}

function dataDir(): string {
  return app.getPath('userData')
}

/** 简易 JSON 文件存储：同步读写 + 原子替换，保证小数据可靠落盘 */
class JsonFile<T> {
  private cache: T
  private readonly filePath: string
  private readonly defaults: T

  constructor(fileName: string, defaults: T) {
    this.filePath = join(dataDir(), 'store', fileName)
    this.defaults = defaults
    this.cache = this.load()
  }

  private load(): T {
    try {
      if (!existsSync(this.filePath)) return structuredClone(this.defaults)
      const raw = readFileSync(this.filePath, 'utf-8')
      const parsed = JSON.parse(raw) as Partial<T>
      return { ...structuredClone(this.defaults), ...parsed }
    } catch {
      return structuredClone(this.defaults)
    }
  }

  get(): T {
    return this.cache
  }

  set(value: T): T {
    this.cache = value
    this.flush()
    return this.cache
  }

  update(patch: Partial<T>): T {
    this.cache = { ...this.cache, ...patch }
    this.flush()
    return this.cache
  }

  private flush(): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true })
      const temp = `${this.filePath}.tmp`
      writeFileSync(temp, JSON.stringify(this.cache, null, 2), 'utf-8')
      renameSync(temp, this.filePath)
    } catch (error) {
      console.error('[store] 写入失败', this.filePath, error)
    }
  }
}

export const settingsStore = new JsonFile<AppSettings>('settings.json', DEFAULT_SETTINGS)

export const aiConfigStore = new JsonFile<AIConfigFile>('ai-config.json', {
  providers: []
})

export const usageStore = new JsonFile<{ records: UsageRecord[] }>('ai-usage.json', { records: [] })

export const historyStore = new JsonFile<HistoryFile>('history.json', { items: [] })

/** 追加一条用量记录，仅保留最近 2000 条 */
export function appendUsage(record: UsageRecord): void {
  const data = usageStore.get()
  usageStore.set({ records: [record, ...data.records].slice(0, 2000) })
}
