import { net } from 'electron'
import type { ProviderProtocol } from '@shared/ai/providers'

export interface AIMessage {
  role: 'user' | 'assistant'
  content: string
}

export type AIErrorCode =
  | 'no_provider'
  | 'unauthorized'
  | 'rate_limit'
  | 'timeout'
  | 'network'
  | 'invalid_output'
  | 'quota'
  | 'cancelled'
  | 'unknown'

export interface TokenUsage {
  input: number
  output: number
  total: number
}

export interface ChatParams {
  protocol: ProviderProtocol
  baseUrl: string
  apiKey: string
  model: string
  system: string
  messages: AIMessage[]
  temperature: number
  maxTokens: number
  timeout: number
  headers?: Record<string, string>
  signal: AbortSignal
  onDelta: (text: string) => void
}

export class AIClientError extends Error {
  code: AIErrorCode
  status?: number

  constructor(message: string, code: AIErrorCode, status?: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

/** 粗略估算 Token：中英文混合按字符数 / 2 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 2)
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '')
}

/** 解析 SSE 流，逐条回调 data 内容 */
async function readSSE(response: Response, onData: (data: string) => void): Promise<void> {
  if (!response.body) throw new AIClientError('响应为空', 'unknown')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    let boundary = buffer.search(/\r?\n\r?\n/)
    while (boundary >= 0) {
      const chunk = buffer.slice(0, boundary)
      buffer = buffer.slice(boundary + (buffer[boundary] === '\r' ? 4 : 2))
      for (const line of chunk.split(/\r?\n/)) {
        if (line.startsWith('data:')) {
          const data = line.slice(5).trim()
          if (data) onData(data)
        }
      }
      boundary = buffer.search(/\r?\n\r?\n/)
    }
  }
}

/** 将 HTTP 状态映射为可读错误 */
function mapHttpError(status: number, body: string): AIClientError {
  const detail = body.slice(0, 300)
  if (status === 401 || status === 403) {
    return new AIClientError(`API Key 无效或权限不足（${status}）：${detail}`, 'unauthorized', status)
  }
  if (status === 429) {
    return new AIClientError('请求过于频繁，已触发限流，请稍后重试', 'rate_limit', status)
  }
  if (status === 402 || status === 400) {
    const isQuota = /quota|balance|insufficient/i.test(detail)
    return new AIClientError(isQuota ? '账户额度不足' : `请求参数有误：${detail}`, isQuota ? 'quota' : 'unknown', status)
  }
  return new AIClientError(`请求失败（${status}）：${detail}`, 'unknown', status)
}

function buildHeaders(protocol: ProviderProtocol, apiKey: string, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(extra ?? {})
  }
  if (protocol === 'anthropic') {
    headers['x-api-key'] = apiKey
    headers['anthropic-version'] = '2023-06-01'
  } else if (protocol === 'gemini') {
    headers['x-goog-api-key'] = apiKey
  } else if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`
  }
  return headers
}

function buildBody(params: ChatParams): { url: string; body: Record<string, unknown> } {
  const base = normalizeBaseUrl(params.baseUrl)

  if (params.protocol === 'anthropic') {
    return {
      url: `${base}/messages`,
      body: {
        model: params.model,
        max_tokens: params.maxTokens,
        temperature: params.temperature,
        system: params.system,
        messages: params.messages.map((m) => ({ role: m.role, content: m.content })),
        stream: true
      }
    }
  }

  if (params.protocol === 'gemini') {
    return {
      url: `${base}/models/${params.model}:streamGenerateContent?alt=sse`,
      body: {
        systemInstruction: { parts: [{ text: params.system }] },
        contents: params.messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }]
        })),
        generationConfig: {
          temperature: params.temperature,
          maxOutputTokens: params.maxTokens
        }
      }
    }
  }

  // OpenAI 兼容协议（覆盖绝大多数供应商）
  return {
    url: `${base}/chat/completions`,
    body: {
      model: params.model,
      temperature: params.temperature,
      max_tokens: params.maxTokens,
      stream: true,
      messages: [{ role: 'system', content: params.system }, ...params.messages]
    }
  }
}

/** 从各类协议的流式分片中提取增量文本 */
function extractDelta(protocol: ProviderProtocol, data: string): string {
  if (data === '[DONE]') return ''
  try {
    const parsed = JSON.parse(data) as Record<string, any>
    if (protocol === 'anthropic') {
      if (parsed.type === 'content_block_delta') return parsed.delta?.text ?? ''
      return ''
    }
    if (protocol === 'gemini') {
      const parts = parsed.candidates?.[0]?.content?.parts
      if (Array.isArray(parts)) return parts.map((p: any) => p.text ?? '').join('')
      return ''
    }
    return parsed.choices?.[0]?.delta?.content ?? ''
  } catch {
    return ''
  }
}

/** 发起流式对话请求，返回完整文本 */
export async function streamChat(params: ChatParams): Promise<{ text: string; usage?: TokenUsage }> {
  const { url, body } = buildBody(params)
  const controller = new AbortController()
  const onAbort = () => controller.abort()
  params.signal.addEventListener('abort', onAbort)

  const timer = setTimeout(() => controller.abort(), params.timeout * 1000)

  try {
    const response = await net.fetch(url, {
      method: 'POST',
      headers: buildHeaders(params.protocol, params.apiKey, params.headers),
      body: JSON.stringify(body),
      signal: controller.signal
    })

    if (!response.ok) {
      const text = await response.text().catch(() => '')
      throw mapHttpError(response.status, text)
    }

    let full = ''
    let usage: TokenUsage | undefined

    await readSSE(response, (data) => {
      const delta = extractDelta(params.protocol, data)
      if (delta) {
        full += delta
        params.onDelta(delta)
      }
      // Gemini 在最后一片返回 usageMetadata
      if (params.protocol === 'gemini') {
        try {
          const parsed = JSON.parse(data)
          const meta = parsed.usageMetadata
          if (meta) {
            usage = {
              input: meta.promptTokenCount ?? 0,
              output: meta.candidatesTokenCount ?? 0,
              total: meta.totalTokenCount ?? 0
            }
          }
        } catch {
          /* 忽略 */
        }
      }
    })

    if (!usage) {
      usage = {
        input: estimateTokens(params.system + params.messages.map((m) => m.content).join('')),
        output: estimateTokens(full),
        total: 0
      }
      usage.total = usage.input + usage.output
    }

    return { text: full, usage }
  } catch (error) {
    if (error instanceof AIClientError) throw error
    if ((error as Error).name === 'AbortError') {
      if (params.signal.aborted) throw new AIClientError('已取消', 'cancelled')
      throw new AIClientError(`请求超时（${params.timeout}s）`, 'timeout')
    }
    throw new AIClientError(`网络请求失败：${(error as Error).message}`, 'network')
  } finally {
    clearTimeout(timer)
    params.signal.removeEventListener('abort', onAbort)
  }
}

/** 轻量连通性测试：发送一次极短补全 */
export async function testConnection(params: Omit<ChatParams, 'onDelta' | 'system' | 'messages' | 'signal'>): Promise<{ text: string }> {
  const controller = new AbortController()
  const result = await streamChat({
    ...params,
    system: '你是连通性测试助手。',
    messages: [{ role: 'user', content: 'ping' }],
    maxTokens: 16,
    timeout: Math.min(params.timeout, 30),
    signal: controller.signal,
    onDelta: () => undefined
  })
  return { text: result.text }
}
