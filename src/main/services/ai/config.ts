import type {
  AIConfigState,
  ProviderConfig,
  ProviderSavePayload,
  ProviderType
} from '@shared/ai/providers'
import { findPreset } from '@shared/ai/providers'
import { aiConfigStore, type StoredProvider } from '../persistence'
import { decryptSecret, encryptSecret, maskSecret } from '../secrets'

export interface ResolvedProvider {
  config: StoredProvider
  apiKey: string
}

function toPublic(stored: StoredProvider): ProviderConfig {
  const { apiKeyCipher, keyHint, ...rest } = stored
  return { ...rest, hasApiKey: Boolean(apiKeyCipher), apiKeyHint: keyHint }
}

export function getConfigState(): AIConfigState {
  const data = aiConfigStore.get()
  return {
    providers: data.providers.map(toPublic),
    defaultProviderId: data.defaultProviderId
  }
}

export function saveProvider(payload: ProviderSavePayload): AIConfigState {
  const data = aiConfigStore.get()
  const existing = data.providers.find((p) => p.id === payload.id)
  const preset = findPreset(payload.providerType ?? 'custom')

  const base: StoredProvider = {
    id: payload.id,
    name: payload.name || preset.label,
    providerType: payload.providerType as ProviderType,
    protocol: payload.protocol ?? preset.protocol,
    baseUrl: payload.baseUrl || preset.baseUrl,
    models: payload.models?.length ? payload.models : preset.models,
    defaultModel: payload.defaultModel || preset.models[0] || '',
    enabled: payload.enabled,
    temperature: payload.temperature ?? 0.2,
    maxTokens: payload.maxTokens ?? 8192,
    timeout: payload.timeout ?? 180,
    maxRetries: payload.maxRetries ?? 1,
    headers: payload.headers
  }

  if (payload.clearApiKey) {
    delete base.apiKeyCipher
    delete base.keyHint
  } else if (payload.apiKey) {
    base.apiKeyCipher = encryptSecret(payload.apiKey)
    base.keyHint = maskSecret(payload.apiKey)
  } else if (existing) {
    base.apiKeyCipher = existing.apiKeyCipher
    base.keyHint = existing.keyHint
  }

  const providers = existing
    ? data.providers.map((p) => (p.id === base.id ? base : p))
    : [...data.providers, base]

  const defaultProviderId = data.defaultProviderId ?? base.id
  aiConfigStore.set({ providers, defaultProviderId })
  return getConfigState()
}

export function removeProvider(id: string): AIConfigState {
  const data = aiConfigStore.get()
  const providers = data.providers.filter((p) => p.id !== id)
  const defaultProviderId = data.defaultProviderId === id ? providers[0]?.id : data.defaultProviderId
  aiConfigStore.set({ providers, defaultProviderId })
  return getConfigState()
}

export function setDefaultProvider(id: string): AIConfigState {
  const data = aiConfigStore.get()
  aiConfigStore.set({ ...data, defaultProviderId: id })
  return getConfigState()
}

/** 解析用于分析的供应商：优先指定，其次默认，最后取第一个可用 */
export function resolveProvider(
  providerId?: string,
  model?: string
): (ResolvedProvider & { model: string }) | null {
  const data = aiConfigStore.get()
  const targetId = providerId || data.defaultProviderId
  const stored =
    data.providers.find((p) => p.id === targetId && p.enabled) ??
    data.providers.find((p) => p.enabled)

  if (!stored) return null
  return {
    config: stored,
    apiKey: decryptSecret(stored.apiKeyCipher),
    model: model || stored.defaultModel
  }
}

export function findProviderById(id: string): ResolvedProvider | null {
  const stored = aiConfigStore.get().providers.find((p) => p.id === id)
  if (!stored) return null
  return { config: stored, apiKey: decryptSecret(stored.apiKeyCipher) }
}
