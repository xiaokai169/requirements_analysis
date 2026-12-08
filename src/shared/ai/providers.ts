export type ProviderType =
  | 'openai'
  | 'azure-openai'
  | 'deepseek'
  | 'qwen'
  | 'moonshot'
  | 'zhipu'
  | 'anthropic'
  | 'gemini'
  | 'ollama'
  | 'custom'

export type ProviderProtocol = 'openai-compatible' | 'anthropic' | 'gemini'

export interface ProviderPreset {
  type: ProviderType
  label: string
  protocol: ProviderProtocol
  baseUrl: string
  models: string[]
  requiresKey: boolean
  docsUrl?: string
}

/** 内置供应商预设 */
export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    type: 'deepseek',
    label: 'DeepSeek',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    requiresKey: true,
    docsUrl: 'https://platform.deepseek.com'
  },
  {
    type: 'openai',
    label: 'OpenAI',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1'],
    requiresKey: true,
    docsUrl: 'https://platform.openai.com'
  },
  {
    type: 'azure-openai',
    label: 'Azure OpenAI',
    protocol: 'openai-compatible',
    baseUrl: '',
    models: [],
    requiresKey: true,
    docsUrl: 'https://portal.azure.com'
  },
  {
    type: 'qwen',
    label: '通义千问',
    protocol: 'openai-compatible',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen-plus', 'qwen-max', 'qwen-turbo'],
    requiresKey: true,
    docsUrl: 'https://dashscope.console.aliyun.com'
  },
  {
    type: 'moonshot',
    label: 'Kimi（Moonshot）',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.moonshot.cn/v1',
    models: ['moonshot-v1-32k', 'moonshot-v1-128k'],
    requiresKey: true,
    docsUrl: 'https://platform.moonshot.cn'
  },
  {
    type: 'zhipu',
    label: '智谱 GLM',
    protocol: 'openai-compatible',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    models: ['glm-4-plus', 'glm-4-flash'],
    requiresKey: true,
    docsUrl: 'https://open.bigmodel.cn'
  },
  {
    type: 'anthropic',
    label: 'Anthropic Claude',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    models: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-20241022'],
    requiresKey: true,
    docsUrl: 'https://console.anthropic.com'
  },
  {
    type: 'gemini',
    label: 'Google Gemini',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    models: ['gemini-2.0-flash', 'gemini-1.5-pro'],
    requiresKey: true,
    docsUrl: 'https://aistudio.google.com'
  },
  {
    type: 'ollama',
    label: 'Ollama（本地）',
    protocol: 'openai-compatible',
    baseUrl: 'http://localhost:11434/v1',
    models: ['qwen2.5:14b', 'llama3.1:8b'],
    requiresKey: false
  },
  {
    type: 'custom',
    label: '自定义（OpenAI 兼容）',
    protocol: 'openai-compatible',
    baseUrl: '',
    models: [],
    requiresKey: true
  }
]

export function findPreset(type: ProviderType): ProviderPreset {
  return PROVIDER_PRESETS.find((p) => p.type === type) ?? PROVIDER_PRESETS[PROVIDER_PRESETS.length - 1]
}

/** 供应商配置（渲染进程可见版本，不含明文 Key） */
export interface ProviderConfig {
  id: string
  name: string
  providerType: ProviderType
  protocol: ProviderProtocol
  baseUrl: string
  hasApiKey: boolean
  apiKeyHint?: string
  models: string[]
  defaultModel: string
  enabled: boolean
  temperature: number
  maxTokens: number
  timeout: number
  maxRetries: number
  headers?: Record<string, string>
}

/** 保存时提交的负载，apiKey 为明文仅传输一次 */
export interface ProviderSavePayload extends ProviderConfig {
  apiKey?: string
  clearApiKey?: boolean
}

export interface AIConfigState {
  providers: ProviderConfig[]
  defaultProviderId?: string
}

export interface ProviderTestResult {
  ok: boolean
  latencyMs?: number
  model?: string
  message?: string
}

export interface UsageRecord {
  id: string
  createdAt: string
  providerId: string
  model: string
  scenario: string
  inputTokens: number
  outputTokens: number
  durationMs: number
  success: boolean
}
