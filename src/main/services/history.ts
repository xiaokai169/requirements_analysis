import type { AnalysisRecord } from '@shared/requirement/types'
import type { HistorySummary } from '@shared/settings'
import { historyStore } from './persistence'

const MAX_HISTORY = 50

export function saveHistory(record: AnalysisRecord): void {
  const { items } = historyStore.get()
  const next = [record, ...items.filter((item) => item.id !== record.id)].slice(0, MAX_HISTORY)
  historyStore.set({ items: next })
}

export function listHistory(): HistorySummary[] {
  return historyStore.get().items.map((item) => ({
    id: item.id,
    createdAt: item.createdAt,
    title: item.analysis?.surface_need ?? item.input.raw_requirement.slice(0, 40),
    requirementType: item.analysis?.requirement_type,
    depth: item.input.depth ?? 'standard',
    status: item.status,
    issueCount: item.issues.length,
    errorCount: item.issues.filter((issue) => issue.level === 'error').length
  }))
}

export function getHistory(id: string): AnalysisRecord | null {
  return historyStore.get().items.find((item) => item.id === id) ?? null
}

export function removeHistory(id: string): void {
  const { items } = historyStore.get()
  historyStore.set({ items: items.filter((item) => item.id !== id) })
}

export function clearHistory(): void {
  historyStore.set({ items: [] })
}
