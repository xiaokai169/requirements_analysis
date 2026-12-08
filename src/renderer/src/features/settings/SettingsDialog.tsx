import { useState } from 'react'
import { Cpu, Info, Settings2, X } from 'lucide-react'
import type { AIConfigState } from '@shared/ai/providers'
import { DEPTH_DESCRIPTIONS, DEPTH_LABELS, type Depth } from '@shared/requirement/types'
import { useSettingsStore } from '../../stores/settingsStore'
import { useUIStore } from '../../stores/uiStore'
import AiSettings from './AiSettings'

interface Props {
  onAiConfigChange?: (state: AIConfigState) => void
}

const SECTIONS = [
  { key: 'general', label: '通用', icon: Settings2 },
  { key: 'ai', label: 'AI 模型', icon: Cpu },
  { key: 'about', label: '关于', icon: Info }
]

export default function SettingsDialog({ onAiConfigChange }: Props): JSX.Element {
  const initialSection = useUIStore((s) => s.settingsSection)
  const closeSettings = useUIStore((s) => s.closeSettings)
  const [section, setSection] = useState(initialSection)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="flex h-[620px] w-[920px] overflow-hidden rounded-xl border border-line bg-surface shadow-2xl">
        <div className="flex w-[180px] shrink-0 flex-col border-r border-line bg-surface-muted/40">
          <div className="flex h-12 items-center px-4 text-[13px] font-semibold">设置</div>
          <nav className="flex-1 p-2">
            {SECTIONS.map((item) => {
              const Icon = item.icon
              return (
                <button
                  key={item.key}
                  className={`mb-0.5 flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[12px] ${
                    section === item.key
                      ? 'bg-accent-soft text-accent'
                      : 'text-content-muted hover:bg-surface hover:text-content'
                  }`}
                  onClick={() => setSection(item.key)}
                >
                  <Icon size={14} />
                  {item.label}
                </button>
              )
            })}
          </nav>
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-4">
            <span className="text-[13px] font-medium">
              {SECTIONS.find((s) => s.key === section)?.label}
            </span>
            <button
              className="rounded p-1 text-content-muted hover:bg-surface-muted"
              onClick={closeSettings}
            >
              <X size={16} />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-hidden">
            {section === 'general' && <GeneralSection />}
            {section === 'ai' && <AiSettings onConfigChange={onAiConfigChange} />}
            {section === 'about' && <AboutSection />}
          </div>
        </div>
      </div>
    </div>
  )
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }): JSX.Element {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-line py-3">
      <div className="min-w-0">
        <div className="text-[12px] text-content">{label}</div>
        {hint && <div className="mt-0.5 text-[11px] leading-4 text-content-muted">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

const selectClass =
  'rounded-md border border-line bg-surface-muted px-2 py-1 text-[12px] text-content outline-none focus:border-accent'

function GeneralSection(): JSX.Element {
  const settings = useSettingsStore((s) => s.settings)
  const update = useSettingsStore((s) => s.update)

  return (
    <div className="h-full overflow-y-auto px-5">
      <Row label="主题">
        <select
          className={selectClass}
          value={settings.theme}
          onChange={(e) => update({ theme: e.target.value as typeof settings.theme })}
        >
          <option value="dark">深色</option>
          <option value="light">浅色</option>
          <option value="system">跟随系统</option>
        </select>
      </Row>

      <Row label="界面缩放" hint="文字看不清时整体放大，选完立即生效">
        <select
          className={selectClass}
          value={String(settings.uiScale || 1.15)}
          onChange={(e) => update({ uiScale: Number(e.target.value) })}
        >
          <option value="1">100%</option>
          <option value="1.1">110%</option>
          <option value="1.15">115%</option>
          <option value="1.25">125%</option>
          <option value="1.35">135%</option>
        </select>
      </Row>

      <Row label="默认分析深度" hint={DEPTH_DESCRIPTIONS[settings.defaultDepth]}>
        <select
          className={selectClass}
          value={settings.defaultDepth}
          onChange={(e) => update({ defaultDepth: e.target.value as Depth })}
        >
          {(['brief', 'standard', 'full'] as Depth[]).map((depth) => (
            <option key={depth} value={depth}>
              {DEPTH_LABELS[depth]}
            </option>
          ))}
        </select>
      </Row>

      <div className="border-b border-line py-3">
        <div className="mb-1 text-[12px] text-content">分析偏好</div>
        <div className="mb-2 text-[11px] leading-4 text-content-muted">
          会附加到每次分析的提示词中，用于约束关注重点与拆解粒度
        </div>
        <textarea
          className="h-20 w-full resize-none rounded-md border border-line bg-surface-muted px-2.5 py-2 text-[12px] leading-5 outline-none focus:border-accent"
          value={settings.analysisPreference}
          onChange={(e) => update({ analysisPreference: e.target.value })}
        />
      </div>

      <Row label="生成后自动复制 Markdown" hint="分析完成后自动写入剪贴板">
        <input
          type="checkbox"
          checked={settings.autoCopyMarkdown}
          onChange={(e) => update({ autoCopyMarkdown: e.target.checked })}
        />
      </Row>
    </div>
  )
}

function AboutSection(): JSX.Element {
  const info = useSettingsStore((s) => s.info)

  return (
    <div className="h-full overflow-y-auto px-5">
      <div className="py-5">
        <h3 className="text-[14px] font-semibold">需求转译台</h3>
        <p className="mt-1 text-[12px] leading-5 text-content-muted">
          输入一段业务需求原文，输出结构化、可拆解、可验收的需求分析。核心不是替你想清楚，而是把不确定的地方明确摆出来。
        </p>
      </div>

      <Row label="版本">
        <span className="text-[12px] text-content-muted">{info?.version ?? '-'}</span>
      </Row>
      <Row label="运行平台">
        <span className="text-[12px] text-content-muted">{info?.platform ?? '-'}</span>
      </Row>

      <div className="py-4">
        <div className="mb-2 text-[12px] text-content">数据目录</div>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-md border border-line bg-surface-muted px-2 py-1.5 text-[11px] text-content-muted">
            {info?.userDataPath ?? '-'}
          </code>
          <button
            className="shrink-0 rounded-md border border-line px-2 py-1 text-[11px] text-content-muted hover:border-line-strong hover:text-content"
            onClick={() => info && window.agent.app.openPath(info.userDataPath)}
          >
            打开
          </button>
        </div>
        <p className="mt-2 text-[10px] leading-4 text-content-muted">
          历史记录与 AI 配置均保存在本机，API Key 经系统密钥链加密，不写入日志。
        </p>
      </div>
    </div>
  )
}
