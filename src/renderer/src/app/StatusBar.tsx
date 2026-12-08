import { Cpu, Database, RefreshCw, Sparkles } from 'lucide-react'
import type { AIConfigState } from '@shared/ai/providers'
import { useAnalysisStore } from '../stores/analysisStore'
import { useSettingsStore } from '../stores/settingsStore'
import { useUIStore } from '../stores/uiStore'
import { useUpdateStore } from '../stores/updateStore'

interface Props {
  aiConfig: AIConfigState | null
}

/** 底部状态栏 */
export default function StatusBar({ aiConfig }: Props): JSX.Element {
  const historyCount = useAnalysisStore((s) => s.history.length)
  const settings = useSettingsStore((s) => s.settings)
  const appInfo = useSettingsStore((s) => s.info)
  const openSettings = useUIStore((s) => s.openSettings)

  // 更新状态：有新版本时在状态栏直接体现
  const updateStatus = useUpdateStore((s) => s.status)
  const updateInfo = useUpdateStore((s) => s.info)
  const openUpdateDialog = useUpdateStore((s) => s.openDialog)
  const checkUpdate = useUpdateStore((s) => s.check)

  const version = updateInfo?.currentVersion ?? appInfo?.version ?? ''
  const updateLabel = (() => {
    if (updateStatus === 'checking') return '检查更新中'
    if (updateStatus === 'available') return `发现 v${updateInfo?.latestVersion ?? ''}`
    if (updateStatus === 'downloading') return '更新下载中'
    if (updateStatus === 'downloaded') return '更新已就绪'
    return version ? `v${version}` : '检查更新'
  })()
  const updateTone =
    updateStatus === 'available' || updateStatus === 'downloading'
      ? 'text-accent'
      : updateStatus === 'downloaded'
        ? 'text-success'
        : ''

  const modelLabel = (() => {
    if (!aiConfig) return '未配置 AI'
    const provider =
      aiConfig.providers.find((p) => p.id === aiConfig.defaultProviderId) ?? aiConfig.providers[0]
    if (!provider) return '未配置 AI'
    if (!provider.hasApiKey && provider.providerType !== 'ollama') {
      return `${provider.name} · 未填 Key`
    }
    return provider.defaultModel || provider.name
  })()

  const missingKey =
    aiConfig?.providers.length === 0 ||
    aiConfig?.providers.every((p) => !p.hasApiKey && p.providerType !== 'ollama')

  return (
    <footer className="flex h-7 shrink-0 items-center justify-between border-t border-line bg-surface px-3 text-[11px] text-content-muted">
      <div className="flex items-center gap-3">
        <span className="flex items-center gap-1">
          <Database size={11} />
          本地历史 {historyCount}
        </span>
        <span className="flex items-center gap-1">
          <Sparkles size={11} />
          默认深度 · {settings.defaultDepth === 'brief' ? '简报' : settings.defaultDepth === 'full' ? '完整' : '标准'}
        </span>
      </div>

      <div className="flex items-center gap-2">
        <button
          className={`flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-surface-muted ${updateTone}`}
          title="检查更新"
          onClick={() => {
            if (updateStatus === 'idle' || updateStatus === 'latest') void checkUpdate(true)
            else openUpdateDialog()
          }}
        >
          <RefreshCw size={11} className={updateStatus === 'checking' ? 'animate-spin' : ''} />
          {updateLabel}
        </button>

        <button
          className={`flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-surface-muted ${
            missingKey ? 'text-warning' : ''
          }`}
          onClick={() => openSettings('ai')}
          title="AI 模型设置"
        >
          <Cpu size={11} />
          {modelLabel}
          {missingKey && <span className="ml-1 rounded bg-warning/15 px-1 text-[10px] text-warning">去配置</span>}
        </button>
      </div>
    </footer>
  )
}
