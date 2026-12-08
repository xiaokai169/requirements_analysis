import { useEffect, useState } from 'react'
import { Check, Loader2, Plus, RefreshCw, Star, Trash2, Zap } from 'lucide-react'
import {
  PROVIDER_PRESETS,
  findPreset,
  type AIConfigState,
  type ProviderConfig,
  type ProviderSavePayload,
  type ProviderType
} from '@shared/ai/providers'
import { useUIStore } from '../../stores/uiStore'

const inputClass =
  'w-full rounded-md border border-line bg-surface-muted px-2.5 py-1.5 text-[12px] text-content outline-none focus:border-accent'

function emptyPayload(type: ProviderType): ProviderSavePayload {
  const preset = findPreset(type)
  return {
    id: crypto.randomUUID(),
    name: preset.label,
    providerType: type,
    protocol: preset.protocol,
    baseUrl: preset.baseUrl,
    hasApiKey: false,
    models: preset.models,
    defaultModel: preset.models[0] ?? '',
    enabled: true,
    temperature: 0.2,
    maxTokens: 8000,
    timeout: 180,
    maxRetries: 1
  }
}

function toPayload(config: ProviderConfig): ProviderSavePayload {
  return { ...config, apiKey: undefined }
}

/** AI 供应商配置面板 */
export default function AiSettings({
  onConfigChange
}: {
  onConfigChange?: (state: AIConfigState) => void
}): JSX.Element {
  const toast = useUIStore((s) => s.toast)
  const [config, setConfig] = useState<AIConfigState | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draft, setDraft] = useState<ProviderSavePayload | null>(null)
  const [apiKey, setApiKey] = useState('')
  const [testing, setTesting] = useState(false)
  const [fetching, setFetching] = useState(false)
  const [testResult, setTestResult] = useState<string | null>(null)
  const [modelsText, setModelsText] = useState('')

  const apply = (state: AIConfigState) => {
    setConfig(state)
    onConfigChange?.(state)
  }

  useEffect(() => {
    window.agent.aiConfig.get().then((state) => {
      apply(state)
      const first = state.providers[0]
      if (first) {
        setSelectedId(first.id)
        setDraft(toPayload(first))
        setModelsText(first.models.join(', '))
      }
    })
  }, [])

  const select = (provider: ProviderConfig) => {
    setSelectedId(provider.id)
    setDraft(toPayload(provider))
    setModelsText(provider.models.join(', '))
    setApiKey('')
    setTestResult(null)
  }

  const createNew = async (type: ProviderType) => {
    const next = emptyPayload(type)
    const state = await window.agent.aiConfig.saveProvider(next)
    apply(state)
    setSelectedId(next.id)
    setDraft(next)
    setModelsText(next.models.join(', '))
    setApiKey('')
  }

  const save = async () => {
    if (!draft) return
    if (!draft.baseUrl.trim()) {
      toast('warning', '请填写接口地址')
      return
    }
    const models = modelsText
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean)
    const payload: ProviderSavePayload = {
      ...draft,
      models,
      defaultModel: draft.defaultModel || models[0] || '',
      apiKey: apiKey.trim() || undefined
    }
    const state = await window.agent.aiConfig.saveProvider(payload)
    apply(state)
    setApiKey('')
    const saved = state.providers.find((p) => p.id === payload.id)
    if (saved) setDraft(toPayload(saved))
    toast('success', '配置已保存')
  }

  const remove = async () => {
    if (!selectedId) return
    const state = await window.agent.aiConfig.removeProvider(selectedId)
    apply(state)
    const first = state.providers[0]
    setSelectedId(first?.id ?? null)
    setDraft(first ? toPayload(first) : null)
    setModelsText(first?.models.join(', ') ?? '')
    toast('info', '已删除配置')
  }

  const setDefault = async () => {
    if (!selectedId) return
    const state = await window.agent.aiConfig.setDefault(selectedId)
    apply(state)
    toast('success', '已设为默认')
  }

  const test = async () => {
    if (!draft) return
    setTesting(true)
    setTestResult(null)
    const models = modelsText
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean)
    // 用表单当前值测试，避免“填了 Key 但没保存”导致空 Key 请求
    const result = await window.agent.aiConfig.testDraft({
      ...draft,
      models,
      defaultModel: draft.defaultModel || models[0] || '',
      apiKey: apiKey.trim() || undefined
    })
    setTesting(false)
    setTestResult(
      result.ok
        ? `连接成功 · ${result.latencyMs ?? 0}ms · ${result.model ?? ''}`
        : `失败：${result.message ?? '未知错误'}`
    )
  }

  const fetchModels = async () => {
    if (!selectedId) return
    setFetching(true)
    const result = await window.agent.aiConfig.fetchModels(selectedId)
    setFetching(false)
    if (result.error) {
      toast('warning', '获取模型失败', result.error)
      return
    }
    setModelsText(result.models.join(', '))
    toast('success', `已获取 ${result.models.length} 个模型，记得保存`)
  }

  return (
    <div className="flex h-full">
      {/* 供应商列表 */}
      <div className="flex w-[210px] shrink-0 flex-col border-r border-line">
        <div className="flex-1 overflow-y-auto p-2">
          {config?.providers.map((provider) => (
            <button
              key={provider.id}
              className={`mb-1 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left ${
                selectedId === provider.id ? 'bg-accent-soft text-accent' : 'hover:bg-surface-muted'
              }`}
              onClick={() => select(provider)}
            >
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  provider.enabled ? 'bg-success' : 'bg-line-strong'
                }`}
              />
              <span className="min-w-0 flex-1 truncate text-[12px]">{provider.name}</span>
              {config.defaultProviderId === provider.id && (
                <Star size={11} className="shrink-0 text-warning" />
              )}
            </button>
          ))}
          {config && config.providers.length === 0 && (
            <p className="px-2 py-6 text-center text-[11px] leading-5 text-content-muted">
              还没有配置
              <br />
              从下方选择供应商开始
            </p>
          )}
        </div>

        <div className="border-t border-line p-2">
          <div className="mb-1 flex items-center gap-1 text-[10px] text-content-muted">
            <Plus size={11} />
            添加供应商
          </div>
          <select
            className={inputClass}
            defaultValue=""
            onChange={(e) => {
              if (e.target.value) {
                createNew(e.target.value as ProviderType)
                e.target.value = ''
              }
            }}
          >
            <option value="">选择预设…</option>
            {PROVIDER_PRESETS.map((preset) => (
              <option key={preset.type} value={preset.type}>
                {preset.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 编辑表单 */}
      <div className="flex-1 overflow-y-auto p-4">
        {!draft ? (
          <div className="flex h-full items-center justify-center text-[12px] text-content-muted">
            选择左侧供应商进行配置，或添加一个新的
          </div>
        ) : (
          <div className="max-w-[560px] space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-[11px] text-content-muted">显示名称</span>
                <input
                  className={inputClass}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] text-content-muted">供应商类型</span>
                <select
                  className={inputClass}
                  value={draft.providerType}
                  onChange={(e) => {
                    const type = e.target.value as ProviderType
                    const preset = findPreset(type)
                    setDraft({
                      ...draft,
                      providerType: type,
                      protocol: preset.protocol,
                      baseUrl: draft.baseUrl || preset.baseUrl,
                      models: draft.models.length ? draft.models : preset.models,
                      defaultModel: draft.defaultModel || preset.models[0] || ''
                    })
                    if (preset.models.length) setModelsText(preset.models.join(', '))
                  }}
                >
                  {PROVIDER_PRESETS.map((preset) => (
                    <option key={preset.type} value={preset.type}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block">
              <span className="mb-1 block text-[11px] text-content-muted">接口地址（Base URL）</span>
              <input
                className={inputClass}
                value={draft.baseUrl}
                placeholder="https://api.example.com/v1"
                onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
              />
            </label>

            <label className="block">
              <span className="mb-1 flex items-center justify-between text-[11px] text-content-muted">
                <span>API Key</span>
                {draft.hasApiKey && <span className="text-success">已保存 {draft.apiKeyHint}</span>}
              </span>
              <input
                className={inputClass}
                type="password"
                value={apiKey}
                placeholder={draft.hasApiKey ? '留空表示不修改' : '粘贴你的 API Key'}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </label>

            <label className="block">
              <span className="mb-1 flex items-center justify-between text-[11px] text-content-muted">
                <span>模型列表（逗号分隔）</span>
                <button
                  className="flex items-center gap-1 text-accent hover:underline"
                  onClick={fetchModels}
                  disabled={fetching || !selectedId}
                >
                  {fetching ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
                  获取模型
                </button>
              </span>
              <input
                className={inputClass}
                value={modelsText}
                placeholder="deepseek-chat, deepseek-reasoner"
                onChange={(e) => setModelsText(e.target.value)}
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-[11px] text-content-muted">默认模型</span>
                <input
                  className={inputClass}
                  value={draft.defaultModel}
                  onChange={(e) => setDraft({ ...draft, defaultModel: e.target.value })}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] text-content-muted">温度（0-2）</span>
                <input
                  className={inputClass}
                  type="number"
                  step="0.1"
                  min={0}
                  max={2}
                  value={draft.temperature}
                  onChange={(e) => setDraft({ ...draft, temperature: Number(e.target.value) })}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] text-content-muted">最大输出 Token</span>
                <input
                  className={inputClass}
                  type="number"
                  value={draft.maxTokens}
                  onChange={(e) => setDraft({ ...draft, maxTokens: Number(e.target.value) })}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] text-content-muted">超时（秒）</span>
                <input
                  className={inputClass}
                  type="number"
                  value={draft.timeout}
                  onChange={(e) => setDraft({ ...draft, timeout: Number(e.target.value) })}
                />
              </label>
            </div>

            <label className="flex items-center gap-2 text-[12px] text-content-muted">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
              />
              启用此配置
            </label>

            <div className="flex items-center gap-2 border-t border-line pt-3">
              <button
                className="flex items-center gap-1 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
                onClick={save}
              >
                <Check size={13} />
                保存
              </button>
              <button
                className="flex items-center gap-1 rounded-md border border-line px-3 py-1.5 text-xs text-content-muted hover:border-line-strong hover:text-content"
                onClick={test}
                disabled={testing}
              >
                {testing ? <Loader2 size={13} className="animate-spin" /> : <Zap size={13} />}
                测试连接
              </button>
              <button
                className="flex items-center gap-1 rounded-md border border-line px-3 py-1.5 text-xs text-content-muted hover:border-line-strong hover:text-content"
                onClick={setDefault}
                disabled={!selectedId}
              >
                <Star size={13} />
                设为默认
              </button>
              <div className="flex-1" />
              <button
                className="flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-danger hover:bg-surface-muted"
                onClick={remove}
              >
                <Trash2 size={13} />
                删除
              </button>
            </div>

            {testResult && (
              <p className={`text-[11px] ${testResult.startsWith('连接成功') ? 'text-success' : 'text-danger'}`}>
                {testResult}
              </p>
            )}
            <p className="text-[10px] leading-4 text-content-muted">
              测试使用当前表单内容，保存后才会用于分析。Key 经系统密钥链加密存储，不会写入日志。
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
