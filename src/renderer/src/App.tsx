import { useEffect, useState } from 'react'
import { Loader2, RotateCcw, Square, XCircle } from 'lucide-react'
import type { AIConfigState } from '@shared/ai/providers'
import TitleBar from './app/TitleBar'
import HistorySidebar from './app/HistorySidebar'
import StatusBar from './app/StatusBar'
import Toasts from './app/Toasts'
import InputForm from './features/input/InputForm'
import ResultView from './features/result/ResultView'
import ChatPanel from './features/result/ChatPanel'
import SettingsDialog from './features/settings/SettingsDialog'
import UpdateDialog from './app/UpdateDialog'
import { useAnalysisStore } from './stores/analysisStore'
import { useSettingsStore } from './stores/settingsStore'
import { useUIStore } from './stores/uiStore'
import { useUpdateStore } from './stores/updateStore'

export default function App(): JSX.Element {
  const loaded = useSettingsStore((s) => s.loaded)
  const loadSettings = useSettingsStore((s) => s.load)
  const uiScale = useSettingsStore((s) => s.settings.uiScale)
  const settingsOpen = useUIStore((s) => s.settingsOpen)

  const status = useAnalysisStore((s) => s.status)
  const stage = useAnalysisStore((s) => s.stage)
  const received = useAnalysisStore((s) => s.received)
  const current = useAnalysisStore((s) => s.current)
  const errorMessage = useAnalysisStore((s) => s.errorMessage)
  const handleEvent = useAnalysisStore((s) => s.handleEvent)
  const handleChatEvent = useAnalysisStore((s) => s.handleChatEvent)
  const handleUpdateEvent = useUpdateStore((s) => s.handleEvent)
  const loadHistory = useAnalysisStore((s) => s.loadHistory)
  const cancel = useAnalysisStore((s) => s.cancel)
  const reset = useAnalysisStore((s) => s.reset)

  const [aiConfig, setAiConfig] = useState<AIConfigState | null>(null)

  useEffect(() => {
    loadSettings()
  }, [loadSettings])

  // 跟随设置调整界面缩放，字号看不清时可在设置里调大
  useEffect(() => {
    if (!loaded) return
    window.agent.app.setZoom?.(uiScale ?? 1.15)
  }, [loaded, uiScale])

  // 订阅分析流事件（只挂一次）
  useEffect(() => {
    if (typeof window.agent.requirement.onEvent !== 'function') return
    return window.agent.requirement.onEvent(handleEvent)
  }, [handleEvent])

  // 订阅对话流事件；旧版 preload 没有该 API 时跳过，避免整页崩溃
  useEffect(() => {
    const subscribe = window.agent.requirement.onChatEvent
    if (typeof subscribe !== 'function') return
    return subscribe(handleChatEvent)
  }, [handleChatEvent])

  useEffect(() => {
    if (!loaded) return
    loadHistory()
    window.agent.aiConfig.get().then(setAiConfig)
  }, [loaded, loadHistory])

  // 订阅更新下载进度；旧版 preload 没有该 API 时跳过
  useEffect(() => {
    const subscribe = window.agent.update?.onEvent
    if (typeof subscribe !== 'function') return
    return subscribe(handleUpdateEvent)
  }, [handleUpdateEvent])

  // 启动后静默检查一次更新，有新版本会在状态栏提示
  useEffect(() => {
    const timer = setTimeout(() => {
      void useUpdateStore.getState().check(false)
    }, 2500)
    return () => clearTimeout(timer)
  }, [])

  // 跟随系统主题
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => {
      if (useSettingsStore.getState().settings.theme === 'system') {
        useSettingsStore.getState().applyTheme()
      }
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  return (
    <div className="flex h-full flex-col overflow-hidden bg-bg">
      <TitleBar />

      <div className="flex min-h-0 flex-1">
        <HistorySidebar />

        <main className="min-w-0 flex-1 bg-bg">
          {status === 'running' ? (
            <RunningView stage={stage} received={received} onCancel={cancel} />
          ) : status === 'error' ? (
            <ErrorView message={errorMessage} onBack={reset} />
          ) : current ? (
            current.status === 'ok' && current.analysis ? (
              <div className="flex h-full">
                <div className="min-w-0 flex-1">
                  <ResultView key={current.id} record={current} />
                </div>
                <ChatPanel record={current} />
              </div>
            ) : (
              <ResultView key={current.id} record={current} />
            )
          ) : (
            <InputForm />
          )}
        </main>
      </div>

      <StatusBar aiConfig={aiConfig} />

      <Toasts />
      {settingsOpen && <SettingsDialog onAiConfigChange={setAiConfig} />}
      <UpdateDialog />
    </div>
  )
}

/** 生成中：展示当前阶段与流式进度 */
function RunningView({
  stage,
  received,
  onCancel
}: {
  stage: string
  received: number
  onCancel: () => void
}): JSX.Element {
  return (
    <div className="flex h-full flex-col items-center justify-center px-8">
      <div className="w-full max-w-[420px] text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <Loader2 size={22} className="animate-spin" />
        </div>
        <h2 className="text-[14px] font-medium text-content">{stage || '正在分析'}</h2>
        <p className="mt-1 text-[11px] text-content-muted">
          {received > 0 ? `已接收 ${received} 字符` : '正在建立分析上下文'}
        </p>

        <div className="mt-5 h-1 overflow-hidden rounded-full bg-surface-muted">
          <div className="h-full w-1/3 animate-pulse rounded-full bg-accent" />
        </div>

        <button
          className="mt-6 inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-[11px] text-content-muted hover:border-danger hover:text-danger"
          onClick={onCancel}
        >
          <Square size={11} />
          停止分析
        </button>
      </div>
    </div>
  )
}

/** 分析失败 */
function ErrorView({ message, onBack }: { message: string | null; onBack: () => void }): JSX.Element {
  return (
    <div className="flex h-full flex-col items-center justify-center px-8">
      <div className="w-full max-w-[480px] text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-danger/10 text-danger">
          <XCircle size={22} />
        </div>
        <h2 className="text-[14px] font-medium text-content">分析没有完成</h2>
        <p className="mt-2 whitespace-pre-wrap text-[12px] leading-5 text-content-muted">
          {message ?? '未知错误'}
        </p>
        <button
          className="mt-5 inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-[12px] font-medium text-white hover:opacity-90"
          onClick={onBack}
        >
          <RotateCcw size={13} />
          返回修改需求
        </button>
      </div>
    </div>
  )
}
