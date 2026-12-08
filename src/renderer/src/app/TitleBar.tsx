import { useEffect, useState } from 'react'
import { Minus, Settings, Square, X, Copy } from 'lucide-react'
import { APP_NAME } from '@shared/constants'
import { useAnalysisStore } from '../stores/analysisStore'
import { useUIStore } from '../stores/uiStore'

/** 自定义标题栏 */
export default function TitleBar(): JSX.Element {
  const [maximized, setMaximized] = useState(false)
  const current = useAnalysisStore((s) => s.current)
  const openSettings = useUIStore((s) => s.openSettings)

  useEffect(() => {
    window.agent.window.isMaximized().then(setMaximized)
    return window.agent.window.onMaximizedChanged(setMaximized)
  }, [])

  return (
    <header className="drag-region flex h-11 shrink-0 items-center justify-between border-b border-line bg-surface px-2">
      <div className="flex items-center gap-2 pl-1">
        <div className="flex h-6 w-6 items-center justify-center rounded-md bg-accent text-white">
          <TranslateGlyph />
        </div>
        <span className="text-[13px] font-semibold tracking-wide">{APP_NAME}</span>
      </div>

      <div className="pointer-events-none absolute left-1/2 -translate-x-1/2">
        <span className="max-w-[420px] truncate text-xs text-content-muted">
          {current?.analysis?.surface_need ?? '把模糊需求，变成可验收的分析'}
        </span>
      </div>

      <div className="no-drag flex items-center gap-1">
        <button
          className="flex h-8 w-8 items-center justify-center rounded-md text-content-muted hover:bg-surface-muted"
          title="设置"
          onClick={() => openSettings()}
        >
          <Settings size={15} />
        </button>

        <div className="mx-1 h-5 w-px bg-line" />

        <button
          className="flex h-8 w-9 items-center justify-center rounded-md text-content-muted hover:bg-surface-muted"
          onClick={() => window.agent.window.minimize()}
          title="最小化"
        >
          <Minus size={15} />
        </button>
        <button
          className="flex h-8 w-9 items-center justify-center rounded-md text-content-muted hover:bg-surface-muted"
          onClick={() => window.agent.window.toggleMaximize()}
          title={maximized ? '还原' : '最大化'}
        >
          {maximized ? <Copy size={13} /> : <Square size={12} />}
        </button>
        <button
          className="flex h-8 w-9 items-center justify-center rounded-md text-content-muted hover:bg-danger hover:text-white"
          onClick={() => window.agent.window.close()}
          title="关闭"
        >
          <X size={15} />
        </button>
      </div>
    </header>
  )
}

function TranslateGlyph(): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M4 5h9M8.5 5v3c0 3-2 5-4.5 6" />
      <path d="M5 11c1.5 2.5 3.5 4.5 6 5.5" />
      <path d="M13 20l4-9 4 9M14.5 17h5" />
    </svg>
  )
}
