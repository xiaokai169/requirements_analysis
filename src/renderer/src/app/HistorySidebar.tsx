import { Plus, Trash2 } from 'lucide-react'
import { DEPTH_LABELS } from '@shared/requirement/types'
import { useAnalysisStore } from '../stores/analysisStore'
import { useUIStore } from '../stores/uiStore'

function formatTime(iso: string): string {
  const date = new Date(iso)
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  if (sameDay) {
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  }
  return date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })
}

/** 左侧历史记录栏 */
export default function HistorySidebar(): JSX.Element {
  const history = useAnalysisStore((s) => s.history)
  const current = useAnalysisStore((s) => s.current)
  const openRecord = useAnalysisStore((s) => s.openRecord)
  const removeRecord = useAnalysisStore((s) => s.removeRecord)
  const clearHistory = useAnalysisStore((s) => s.clearHistory)
  const newAnalysis = useAnalysisStore((s) => s.newAnalysis)
  const toast = useUIStore((s) => s.toast)

  return (
    <aside className="flex w-[264px] shrink-0 flex-col border-r border-line bg-surface">
      <div className="flex h-10 items-center justify-between px-3">
        <span className="text-[12px] font-medium text-content">历史记录</span>
        <button
          className="flex items-center gap-1 rounded-md bg-accent px-2 py-1 text-[11px] text-white hover:opacity-90"
          onClick={newAnalysis}
        >
          <Plus size={12} />
          新建分析
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-2">
        {history.length === 0 ? (
          <p className="mt-10 px-3 text-center text-[11px] leading-5 text-content-muted">
            还没有分析记录
            <br />
            右侧输入一段需求原文开始
          </p>
        ) : (
          history.map((item) => (
            <div
              key={item.id}
              className={`group mb-1 cursor-pointer rounded-md border px-2.5 py-2 transition ${
                current?.id === item.id
                  ? 'border-accent bg-accent-soft'
                  : 'border-transparent hover:bg-surface-muted'
              }`}
              onClick={() => openRecord(item.id)}
            >
              <div className="flex items-start gap-1.5">
                <span
                  className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${
                    item.status === 'insufficient'
                      ? 'bg-warning'
                      : item.errorCount > 0
                        ? 'bg-danger'
                        : 'bg-success'
                  }`}
                />
                <p className="line-clamp-2 min-w-0 flex-1 text-[12px] leading-4 text-content">
                  {item.title}
                </p>
                <button
                  className="hidden h-4 w-4 shrink-0 items-center justify-center rounded text-content-muted hover:text-danger group-hover:flex"
                  title="删除"
                  onClick={(event) => {
                    event.stopPropagation()
                    removeRecord(item.id)
                    toast('info', '已删除记录')
                  }}
                >
                  <Trash2 size={11} />
                </button>
              </div>
              <div className="mt-1 flex items-center gap-1.5 pl-3 text-[10px] text-content-muted">
                <span>{formatTime(item.createdAt)}</span>
                <span>·</span>
                <span>{DEPTH_LABELS[item.depth]}</span>
                {item.requirementType && (
                  <>
                    <span>·</span>
                    <span>{item.requirementType}</span>
                  </>
                )}
                {item.errorCount > 0 && (
                  <span className="text-danger">· {item.errorCount} 项未通过</span>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {history.length > 0 && (
        <div className="border-t border-line p-2">
          <button
            className="w-full rounded-md py-1 text-[11px] text-content-muted hover:bg-surface-muted hover:text-danger"
            onClick={async () => {
              await clearHistory()
              toast('info', '已清空历史')
            }}
          >
            清空历史
          </button>
        </div>
      )}
    </aside>
  )
}
