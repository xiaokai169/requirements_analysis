import { app, net, shell, type WebContents } from 'electron'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { IPC } from '@shared/ipc'
import { MIN_REQUIREMENT_LENGTH } from '@shared/constants'
import type {
  AnalysisMeta,
  AnalysisRecord,
  AnalysisStreamEvent,
  ChatMessage,
  ChatReply,
  ChatRequest,
  ChatStreamEvent,
  DiagramSpec,
  ModelResponse,
  RequirementAnalysis,
  RequirementInput,
  ScanTable,
  ValidationIssue
} from '@shared/requirement/types'
import { jsonrepair } from 'jsonrepair'
import type { z, ZodTypeAny } from 'zod'
import { chatResponseSchema, modelResponseSchema, prototypeResponseSchema } from '@shared/requirement/schema'
import { hasBlockingIssue, validateAnalysis } from '@shared/requirement/rules'
import { diffAnalysis } from '@shared/requirement/diff'
import { renderAnalysisMarkdown, renderInsufficientMarkdown } from '@shared/requirement/markdown'
import type { ProviderSavePayload, ProviderTestResult, UsageRecord } from '@shared/ai/providers'
import { findPreset } from '@shared/ai/providers'
import { appendUsage, settingsStore, usageStore, type StoredProvider } from '../persistence'
import { saveHistory, getHistory } from '../history'
import {
  findProviderById,
  getConfigState,
  removeProvider,
  resolveProvider,
  saveProvider,
  setDefaultProvider
} from './config'
import { AIClientError, streamChat, testConnection, type AIMessage, type TokenUsage } from './client'
import { buildProjectDigest, type ProjectDigestEntry } from '../projectDigest'
import { buildReferenceContents, type ReferenceContent } from '../referenceFiles'
import {
  buildAnalysisSystemPrompt,
  buildAnalysisUserMessage,
  buildChatSystemPrompt,
  buildChatUserMessage,
  buildLocalMissingForShortInput,
  buildPrototypeHtmlSystemPrompt,
  buildPrototypeHtmlUserMessage,
  buildPrototypeSystemPrompt,
  buildPrototypeUserMessage,
  buildRepairMessage
} from './prompt'

/** 正在进行的分析请求，用于取消 */
const activeRequests = new Map<string, AbortController>()

const MAX_ATTEMPTS = 3

function send(sender: WebContents, event: AnalysisStreamEvent): void {
  if (!sender.isDestroyed()) sender.send(IPC.analyzeEvent, event)
}

/** 宽松解析：先按原文解析，失败时用 jsonrepair 修复（模型常在字符串里写未转义引号或漏逗号） */
/** 修复 mermaid 标签里未转义的英文双引号：A["提交"] → A[提交] */
function fixMermaidQuotes(text: string): string {
  return text
    .replace(/\["([^"[\]]*)"\]/g, '[$1]')
    .replace(/\("([^"()]*)"\)/g, '($1)')
    .replace(/\{"([^"{}]*)"\}/g, '{$1}')
    .replace(/\|"([^"|]*)"\|/g, '|$1|')
}

/** 宽松解析：先按原文解析，失败时用 jsonrepair 修复（模型常在字符串里写未转义引号或漏逗号） */
function parseJsonLoose(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(text) }
  } catch (firstError) {
    try {
      return { ok: true, value: JSON.parse(jsonrepair(text)) }
    } catch {
      // 两次都失败时返回原始错误，便于定位真实位置
      return { ok: false, error: (firstError as Error).message }
    }
  }
}

/** 依次尝试「原文 → 去引号修复」，每个候选都带 jsonrepair 兜底，取第一个通过 Schema 的结果 */
function parseStrictly<S extends ZodTypeAny>(
  text: string,
  schema: S
): { ok: true; value: z.infer<S> } | { ok: false; error: string } {
  const cleaned = fixMermaidQuotes(text)
  const candidates = cleaned === text ? [text] : [text, cleaned]

  let parseError = ''
  let schemaError = ''
  for (const candidate of candidates) {
    const parsed = parseJsonLoose(candidate)
    if (!parsed.ok) {
      parseError = `JSON 解析失败：${parsed.error}`
      continue
    }
    const result = schema.safeParse(parsed.value)
    if (result.success) return { ok: true, value: result.data }
    schemaError = `结构不符合契约：${result.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join('.') || '根'}：${issue.message}`)
      .join('；')}`
  }
  return { ok: false, error: schemaError || parseError || '模型输出无法解析' }
}

/** 解析失败时的重试指令：按错误类型给出针对性要求，避免重复踩同一个坑 */
function buildParseRetryMessage(error: string): string {
  if (error.includes('截断')) {
    return '上一次输出被截断。请大幅精简后重新输出完整 JSON：每个数组不超过 3 项、每条不超过 20 字；任务不超过 6 条；技术要点不超过 2 条；图只保留 1 张（思维导图或流程图二选一），节点不超过 8 个；其余内容一律省略。'
  }
  if (error.includes('Required')) {
    return `上一次输出缺少必填字段（${error}）。analysis 下的 12 个字段一个都不能省：requirement_type、surface_need、real_goal、ambiguities、assumptions、product_requirements、acceptance_criteria、tech_notes、tasks、hidden_work、risks、next_steps。若篇幅不够，请压缩每项字数（每条不超过 30 字、数组不超过 5 项、任务不超过 10 条），但字段必须齐全，重新输出完整 JSON。`
  }
  if (error.includes('JSON 解析失败')) {
    return '上一次输出不是合法 JSON，常见原因是字符串里出现未转义的英文双引号或漏写逗号。请检查：mermaid 节点标签直接写中文、不要用英文双引号；字符串内部若必须出现双引号，写成 \\"。只输出一个 JSON 对象，第一个字符必须是 {，最后一个字符必须是 }，不要任何解释或代码块。'
  }
  return `上一次输出无法解析：${error}。请只输出一个 JSON 对象，第一个字符必须是 {，最后一个字符必须是 }，不要任何解释、前言或 Markdown 代码块。`
}

/** 提取顶层 JSON 对象：按括号配对定位结尾，避免截断输出被误判成「结构缺失字段」 */
function sliceJsonObject(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  let text = raw.trim()
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) text = fence[1].trim()

  const start = text.indexOf('{')
  if (start < 0) return { ok: false, error: '模型没有返回 JSON，只输出了说明文字' }

  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{' || ch === '[') depth += 1
    else if (ch === '}' || ch === ']') {
      depth -= 1
      if (depth === 0) return { ok: true, value: text.slice(start, i + 1) }
    }
  }
  return { ok: false, error: '输出被截断，JSON 未闭合，通常是内容超过了 max_tokens' }
}

/** 从模型输出中抽取并校验 JSON */
function parseModelOutput(raw: string): { ok: true; value: ModelResponse } | { ok: false; error: string } {
  const sliced = sliceJsonObject(raw)
  if (!sliced.ok) return sliced
  return parseStrictly(sliced.value, modelResponseSchema)
}

/** 汇总各项目里读到的表结构，按表名去重 */
function collectScanTables(digest?: ProjectDigestEntry[]): ScanTable[] | undefined {
  if (!digest || digest.length === 0) return undefined
  const map = new Map<string, ScanTable>()
  for (const entry of digest) {
    for (const table of entry.summary.database_tables ?? []) {
      if (!map.has(table.name)) map.set(table.name, table)
    }
  }
  return map.size > 0 ? [...map.values()] : undefined
}

function buildMeta(
  resolved: NonNullable<ReturnType<typeof resolveProvider>>,
  startedAt: number,
  attempts: number,
  tokens: TokenUsage
): AnalysisMeta {
  return {
    providerId: resolved.config.id,
    providerName: resolved.config.name,
    model: resolved.model,
    durationMs: Date.now() - startedAt,
    tokens,
    attempts
  }
}

function emptyTokens(): TokenUsage {
  return { input: 0, output: 0, total: 0 }
}

function addTokens(target: TokenUsage, delta?: TokenUsage): void {
  if (!delta) return
  target.input += delta.input
  target.output += delta.output
  target.total += delta.total
}

/** 执行一次需求分析，全过程通过流式事件回传 */
export async function analyzeRequirement(
  input: RequirementInput,
  requestId: string,
  sender: WebContents
): Promise<void> {
  const startedAt = Date.now()
  const controller = new AbortController()
  activeRequests.set(requestId, controller)
  send(sender, { type: 'start', requestId })

  const depth = input.depth ?? 'standard'

  try {
    // 1. 本地预检：原文过短直接追问，不消耗模型调用
    if (input.raw_requirement.trim().length < MIN_REQUIREMENT_LENGTH) {
      const missing = buildLocalMissingForShortInput(input.raw_requirement)
      const reason = '需求描述过短，无法判断具体对象与目标'
      const record: AnalysisRecord = {
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        input,
        status: 'insufficient',
        missing,
        reason,
        issues: [],
        markdown: renderInsufficientMarkdown(input, missing, reason),
        meta: {
          durationMs: Date.now() - startedAt,
          attempts: 0,
          providerId: undefined,
          providerName: undefined,
          model: undefined,
          tokens: emptyTokens()
        }
      }
      saveHistory(record)
      send(sender, { type: 'done', requestId, record })
      return
    }

    // 2. 解析供应商
    const resolved = resolveProvider()
    if (!resolved) {
      send(sender, {
        type: 'error',
        requestId,
        message: '尚未配置可用的 AI 供应商，请先在设置中完成配置',
        code: 'no_provider'
      })
      return
    }

    // 3. 组装提示词：已有项目/参考文件在此时才读取，避免空转
    const preference = settingsStore.get().analysisPreference
    const existingProject = (input.project_context?.projects?.length ?? 0) > 0
    const referenceFiles = (input.reference_files ?? []).filter(
      (file) => file && typeof file.path === 'string' && file.path.trim().length > 0
    )
    const system = buildAnalysisSystemPrompt(depth, preference, existingProject, referenceFiles.length > 0)

    let digest: ProjectDigestEntry[] | undefined
    if (existingProject) {
      digest = await buildProjectDigest(
        input.project_context?.projects ?? [],
        input.raw_requirement,
        (text) => send(sender, { type: 'stage', requestId, stage: text })
      )
      if (controller.signal.aborted) return
    }

    let references: ReferenceContent[] | undefined
    if (referenceFiles.length > 0) {
      references = await buildReferenceContents(referenceFiles, (text) =>
        send(sender, { type: 'stage', requestId, stage: text })
      )
      if (controller.signal.aborted) return
    }

    const messages: AIMessage[] = [
      { role: 'user', content: buildAnalysisUserMessage(input, digest, references) }
    ]
    const tokens = emptyTokens()

    let attempts = 0
    let lastRaw = ''
    let analysis: RequirementAnalysis | null = null
    let diagrams: DiagramSpec[] = []
    let insufficient: { missing: Array<{ field: string; question: string; why: string }>; reason: string } | null =
      null
    let issues: ValidationIssue[] = []

    while (attempts < MAX_ATTEMPTS) {
      attempts += 1
      send(sender, {
        type: 'stage',
        requestId,
        stage:
          attempts === 1
            ? '正在解析需求并识别歧义'
            : '上一轮未通过校验，正在按问题清单修正'
      })

      const response = await streamChat({
        protocol: resolved.config.protocol,
        baseUrl: resolved.config.baseUrl,
        apiKey: resolved.apiKey,
        model: resolved.model,
        system,
        messages,
        temperature: resolved.config.temperature,
        maxTokens: resolved.config.maxTokens,
        timeout: resolved.config.timeout,
        headers: resolved.config.headers,
        signal: controller.signal,
        onDelta: (text) => send(sender, { type: 'delta', requestId, text })
      })

      lastRaw = response.text
      addTokens(tokens, response.usage)

      const parsed = parseModelOutput(lastRaw)
      if (!parsed.ok) {
        issues = [{ rule: 'schema', level: 'error', message: parsed.error }]
        messages.push(
          { role: 'assistant', content: lastRaw },
          { role: 'user', content: buildParseRetryMessage(parsed.error) }
        )
        continue
      }

      if (parsed.value.status === 'insufficient') {
        insufficient = { missing: parsed.value.missing, reason: parsed.value.reason }
        analysis = null
        break
      }

      analysis = parsed.value.analysis
      diagrams = parsed.value.diagrams ?? []
      issues = validateAnalysis(analysis, depth, { existingProject })
      if (!hasBlockingIssue(issues)) break

      if (attempts < MAX_ATTEMPTS) {
        const blocking = issues.filter((issue) => issue.level === 'error').map((issue) => issue.message)
        messages.push(
          { role: 'assistant', content: lastRaw },
          { role: 'user', content: buildRepairMessage(blocking, lastRaw) }
        )
      }
    }

    const meta = buildMeta(resolved, startedAt, attempts, tokens)

    // 4. 信息不足
    if (insufficient) {
      const record: AnalysisRecord = {
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        input,
        status: 'insufficient',
        missing: insufficient.missing,
        reason: insufficient.reason,
        issues: [],
        markdown: renderInsufficientMarkdown(input, insufficient.missing, insufficient.reason),
        meta
      }
      saveHistory(record)
      send(sender, { type: 'done', requestId, record })
      return
    }

    if (!analysis) {
      const reason = issues[0]?.message ?? '未知原因'
      // 截断通常是 max_tokens 不够，给出可直接操作的排查建议
      const hint = reason.includes('截断')
        ? '。建议：在「设置 - AI 模型」里把「最大输出 Token」调高（如 16384，需模型支持），或改用「标准/简报」深度后重试'
        : ''
      send(sender, {
        type: 'error',
        requestId,
        message: `模型输出始终不符合契约：${reason}${hint}`,
        code: 'invalid_output'
      })
      return
    }

    // 5. 成功（可能带未修复的警告）
    const record: AnalysisRecord = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      input,
      status: 'ok',
      analysis,
      issues,
      markdown: renderAnalysisMarkdown(analysis, input, meta, issues),
      meta,
      diagrams,
      // 把本次读到的真实表结构一并存下来，结果页可以直接查看
      scan_tables: collectScanTables(digest)
    }
    saveHistory(record)
    send(sender, { type: 'done', requestId, record })
  } catch (error) {
    const isClientError = error instanceof AIClientError
    send(sender, {
      type: 'error',
      requestId,
      message: isClientError ? error.message : (error as Error).message,
      code: isClientError ? error.code : 'unknown'
    })
  } finally {
    activeRequests.delete(requestId)
    const resolved = resolveProvider()
    if (resolved) {
      appendUsage({
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        providerId: resolved.config.id,
        model: resolved.model,
        scenario: 'analysis',
        inputTokens: 0,
        outputTokens: 0,
        durationMs: Date.now() - startedAt,
        success: true
      } satisfies UsageRecord)
    }
  }
}

export function cancelAnalysis(requestId: string): void {
  const controller = activeRequests.get(requestId)
  if (controller) {
    controller.abort()
    activeRequests.delete(requestId)
  }
}

// ---------- 多轮对话 ----------

/** 正在进行的对话请求 */
const activeChatRequests = new Map<string, AbortController>()

function sendChat(sender: WebContents, event: ChatStreamEvent): void {
  if (!sender.isDestroyed()) sender.send(IPC.chatEvent, event)
}

function parseChatOutput(raw: string): { ok: true; value: ChatReply } | { ok: false; error: string } {
  const sliced = sliceJsonObject(raw)
  if (!sliced.ok) return sliced
  return parseStrictly(sliced.value, chatResponseSchema)
}

/** 基于当前分析结果进行一轮对话 */
export async function chatWithAnalysis(
  request: ChatRequest,
  requestId: string,
  sender: WebContents
): Promise<void> {
  const startedAt = Date.now()
  const controller = new AbortController()
  activeChatRequests.set(requestId, controller)
  sendChat(sender, { type: 'start', requestId })

  try {
    const resolved = resolveProvider()
    if (!resolved) {
      sendChat(sender, {
        type: 'error',
        requestId,
        message: '尚未配置可用的 AI 供应商，请先在设置中完成配置',
        code: 'no_provider'
      })
      return
    }

    const depth = request.input.depth ?? 'standard'
    const existingProject = (request.input.project_context?.projects?.length ?? 0) > 0
    const system = buildChatSystemPrompt(depth, existingProject)
    const messages: AIMessage[] = [{ role: 'user', content: buildChatUserMessage(request) }]
    const tokens = emptyTokens()

    let reply: ChatReply | null = null
    let issues: ValidationIssue[] = []
    let markdown = ''
    let diagrams: DiagramSpec[] = []
    let attempts = 0

    while (attempts < MAX_ATTEMPTS) {
      attempts += 1
      sendChat(sender, {
        type: 'stage',
        requestId,
        stage: attempts === 1 ? '正在理解你的问题' : '正在按校验结果修正'
      })

      const response = await streamChat({
        protocol: resolved.config.protocol,
        baseUrl: resolved.config.baseUrl,
        apiKey: resolved.apiKey,
        model: resolved.model,
        system,
        messages,
        temperature: resolved.config.temperature,
        maxTokens: resolved.config.maxTokens,
        timeout: resolved.config.timeout,
        headers: resolved.config.headers,
        signal: controller.signal,
        onDelta: (text) => sendChat(sender, { type: 'delta', requestId, text })
      })

      addTokens(tokens, response.usage)
      const parsed = parseChatOutput(response.text)

      if (!parsed.ok) {
        messages.push(
          { role: 'assistant', content: response.text },
          { role: 'user', content: buildParseRetryMessage(parsed.error) }
        )
        continue
      }

      reply = parsed.value

      if (reply.status === 'revised') {
        issues = validateAnalysis(reply.analysis, depth, { existingProject })
        diagrams = reply.diagrams ?? []
        if (hasBlockingIssue(issues) && attempts < MAX_ATTEMPTS) {
          const blocking = issues.filter((issue) => issue.level === 'error').map((issue) => issue.message)
          messages.push(
            { role: 'assistant', content: response.text },
            { role: 'user', content: buildRepairMessage(blocking, response.text) }
          )
          continue
        }
        const meta = buildMeta(resolved, startedAt, attempts, tokens)
        markdown = renderAnalysisMarkdown(reply.analysis, request.input, meta, issues)
      }
      break
    }

    if (!reply) {
      sendChat(sender, {
        type: 'error',
        requestId,
        message: '模型回复始终不符合契约，请重试',
        code: 'invalid_output'
      })
      return
    }

    const record = getHistory(request.recordId)
    if (!record) {
      sendChat(sender, { type: 'error', requestId, message: '记录不存在，可能已被删除' })
      return
    }

    const now = new Date().toISOString()
    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: request.message,
      createdAt: now
    }
    const willRevise = reply.status === 'revised'
    // 新一轮修订会取代此前尚未确认的改动，避免多个版本互相冲突
    const baseMessages = (record.messages ?? []).map((message) =>
      willRevise && message.pending
        ? { ...message, pending: undefined, revisionState: 'discarded' as const }
        : message
    )
    const assistantMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: reply.reply,
      createdAt: new Date().toISOString(),
      revised: willRevise,
      // 把本轮实际改动算出来，对话里直接展示
      changes:
        reply.status === 'revised' && record.analysis
          ? diffAnalysis(record.analysis, reply.analysis)
          : undefined,
      // 修订结果先挂为待确认，用户点「确认使用」后才写入文档
      pending:
        reply.status === 'revised'
          ? { analysis: reply.analysis, diagrams: diagrams.length > 0 ? diagrams : record.diagrams }
          : undefined
    }
    const nextMessages = [...baseMessages, userMessage, assistantMessage]

    // 注意：这里只保存对话，不修改 analysis / markdown，改动等用户确认
    const updated: AnalysisRecord = { ...record, messages: nextMessages }
    saveHistory(updated)

    sendChat(sender, {
      type: 'done',
      requestId,
      result: {
        recordId: request.recordId,
        status: reply.status,
        reply: reply.reply,
        analysis: reply.status === 'revised' ? reply.analysis : undefined,
        issues: reply.status === 'revised' ? issues : undefined,
        markdown: reply.status === 'revised' ? markdown : undefined,
        missing: reply.status === 'insufficient' ? reply.missing : undefined,
        diagrams: reply.status === 'revised' && diagrams.length > 0 ? diagrams : undefined,
        messages: nextMessages
      }
    })
  } catch (error) {
    const isClientError = error instanceof AIClientError
    sendChat(sender, {
      type: 'error',
      requestId,
      message: isClientError ? error.message : (error as Error).message,
      code: isClientError ? error.code : 'unknown'
    })
  } finally {
    activeChatRequests.delete(requestId)
  }
}

export function cancelChat(requestId: string): void {
  const controller = activeChatRequests.get(requestId)
  if (controller) {
    controller.abort()
    activeChatRequests.delete(requestId)
  }
}

// ---------- 原型说明 ----------

/** 基于已确认的分析生成页面说明型原型，并写回历史记录 */
export async function generatePrototype(
  recordId: string
): Promise<{ ok: true; record: AnalysisRecord } | { ok: false; error: string }> {
  const record = getHistory(recordId)
  if (!record?.analysis) return { ok: false, error: '找不到对应的分析结果，可能已被删除' }

  const resolved = resolveProvider()
  if (!resolved) return { ok: false, error: '尚未配置可用的 AI 供应商，请先在设置中完成配置' }

  const controller = new AbortController()
  const startedAt = Date.now()

  try {
    const response = await streamChat({
      protocol: resolved.config.protocol,
      baseUrl: resolved.config.baseUrl,
      apiKey: resolved.apiKey,
      model: resolved.model,
      system: buildPrototypeSystemPrompt(),
      messages: [
        { role: 'user', content: buildPrototypeUserMessage(record.analysis, record.input) }
      ],
      temperature: resolved.config.temperature,
      maxTokens: resolved.config.maxTokens,
      timeout: resolved.config.timeout,
      headers: resolved.config.headers,
      signal: controller.signal,
      onDelta: () => undefined
    })

    const sliced = sliceJsonObject(response.text)
    if (!sliced.ok) return { ok: false, error: sliced.error }

    const parsed = parseStrictly(sliced.value, prototypeResponseSchema)
    if (!parsed.ok) return { ok: false, error: parsed.error }

    const updated: AnalysisRecord = { ...record, prototype: parsed.value.prototype }
    saveHistory(updated)
    return { ok: true, record: updated }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '生成原型失败' }
  } finally {
    appendUsage({
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      providerId: resolved.config.id,
      model: resolved.model,
      scenario: 'prototype',
      inputTokens: 0,
      outputTokens: 0,
      durationMs: Date.now() - startedAt,
      success: true
    } satisfies UsageRecord)
  }
}

// ---------- HTML 原型 ----------

/** 从模型输出中提取完整 HTML；没有闭合标签时视为截断 */
function extractHtml(raw: string): string | null {
  let text = raw.trim()
  const fence = text.match(/```(?:html)?\s*([\s\S]*?)```/i)
  if (fence) text = fence[1].trim()

  const lower = text.toLowerCase()
  const doctype = lower.indexOf('<!doctype')
  const start = doctype >= 0 ? doctype : lower.indexOf('<html')
  if (start < 0) return null

  const end = lower.lastIndexOf('</html>')
  if (end < 0 || end <= start) return null

  return text.slice(start, end + '</html>'.length)
}

/** 生成单文件 HTML 原型并写入用户数据目录，可用默认浏览器打开 */
export async function generatePrototypeHtml(
  recordId: string
): Promise<{ ok: true; record: AnalysisRecord; filePath: string } | { ok: false; error: string }> {
  const record = getHistory(recordId)
  if (!record?.analysis) return { ok: false, error: '找不到对应的分析结果，可能已被删除' }

  const resolved = resolveProvider()
  if (!resolved) return { ok: false, error: '尚未配置可用的 AI 供应商，请先在设置中完成配置' }

  const controller = new AbortController()
  const startedAt = Date.now()

  try {
    const response = await streamChat({
      protocol: resolved.config.protocol,
      baseUrl: resolved.config.baseUrl,
      apiKey: resolved.apiKey,
      model: resolved.model,
      system: buildPrototypeHtmlSystemPrompt(),
      messages: [
        {
          role: 'user',
          content: buildPrototypeHtmlUserMessage(record.analysis, record.input, record.prototype)
        }
      ],
      temperature: resolved.config.temperature,
      maxTokens: resolved.config.maxTokens,
      timeout: resolved.config.timeout,
      headers: resolved.config.headers,
      signal: controller.signal,
      onDelta: () => undefined
    })

    const html = extractHtml(response.text)
    if (!html) {
      return {
        ok: false,
        error: '模型没有返回完整 HTML（可能被截断），请调高「最大输出 Token」或重新生成'
      }
    }

    const dir = join(app.getPath('userData'), 'prototypes')
    await mkdir(dir, { recursive: true })
    const safeTitle =
      record.analysis.surface_need.replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 30) || 'prototype'
    const filePath = join(dir, `${safeTitle}-${Date.now()}.html`)
    await writeFile(filePath, html, 'utf-8')

    const updated: AnalysisRecord = {
      ...record,
      prototypeHtml: {
        filePath,
        createdAt: new Date().toISOString(),
        pageCount: record.prototype?.pages.length ?? 0
      }
    }
    saveHistory(updated)
    return { ok: true, record: updated, filePath }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '生成 HTML 原型失败' }
  } finally {
    appendUsage({
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      providerId: resolved.config.id,
      model: resolved.model,
      scenario: 'prototype-html',
      inputTokens: 0,
      outputTokens: 0,
      durationMs: Date.now() - startedAt,
      success: true
    } satisfies UsageRecord)
  }
}

/** 用系统默认浏览器打开已生成的 HTML 原型 */
export async function openPrototypeHtml(
  recordId: string
): Promise<{ ok: boolean; error?: string }> {
  const record = getHistory(recordId)
  const filePath = record?.prototypeHtml?.filePath
  if (!filePath) return { ok: false, error: '还没有生成 HTML 原型' }

  // 只允许打开我们自己生成的目录，避免被利用打开任意文件
  const dir = join(app.getPath('userData'), 'prototypes')
  if (!filePath.startsWith(dir)) return { ok: false, error: '原型文件路径无效' }
  if (!existsSync(filePath)) return { ok: false, error: '原型文件已被删除，请重新生成' }

  const error = await shell.openPath(filePath)
  return error ? { ok: false, error } : { ok: true }
}

// ---------- 对话改动的确认 / 放弃 ----------

/** 把对话里待确认的改动写入文档：重新校验、重渲染 Markdown 后保存 */
export function applyChatRevision(
  recordId: string,
  messageId: string
): { ok: true; record: AnalysisRecord } | { ok: false; error: string } {
  const record = getHistory(recordId)
  if (!record) return { ok: false, error: '记录不存在，可能已被删除' }

  const target = (record.messages ?? []).find((message) => message.id === messageId)
  if (!target?.pending) return { ok: false, error: '这条改动已失效，请重新讨论生成' }

  const analysis = target.pending.analysis
  const depth = record.input.depth ?? 'standard'
  const existingProject = (record.input.project_context?.projects?.length ?? 0) > 0
  const issues = validateAnalysis(analysis, depth, { existingProject })
  const diagrams =
    target.pending.diagrams && target.pending.diagrams.length > 0
      ? target.pending.diagrams
      : record.diagrams
  const messages = (record.messages ?? []).map((message) =>
    message.id === messageId
      ? { ...message, pending: undefined, revisionState: 'applied' as const }
      : message
  )

  const updated: AnalysisRecord = {
    ...record,
    analysis,
    issues,
    markdown: renderAnalysisMarkdown(analysis, record.input, record.meta, issues),
    diagrams,
    // 分析变了，旧原型不再对应
    prototype: undefined,
    messages
  }
  saveHistory(updated)
  return { ok: true, record: updated }
}

/** 放弃某条待确认改动：文档保持原样，仅在对话里标记已放弃 */
export function discardChatRevision(
  recordId: string,
  messageId: string
): { ok: true; record: AnalysisRecord } | { ok: false; error: string } {
  const record = getHistory(recordId)
  if (!record) return { ok: false, error: '记录不存在，可能已被删除' }

  let found = false
  const messages = (record.messages ?? []).map((message) => {
    if (message.id !== messageId) return message
    found = true
    return { ...message, pending: undefined, revisionState: 'discarded' as const }
  })
  if (!found) return { ok: false, error: '消息不存在，可能已被删除' }

  const updated: AnalysisRecord = { ...record, messages }
  saveHistory(updated)
  return { ok: true, record: updated }
}

// ---------- 手动编辑分析结果 ----------

/** 手动调整分析内容：重新校验、重新渲染 Markdown 并保存 */
export function updateAnalysis(
  recordId: string,
  analysis: RequirementAnalysis
): { ok: true; record: AnalysisRecord } | { ok: false; error: string } {
  const record = getHistory(recordId)
  if (!record?.analysis) return { ok: false, error: '记录不存在，可能已被删除' }

  const depth = record.input.depth ?? 'standard'
  const existingProject = (record.input.project_context?.projects?.length ?? 0) > 0
  const issues = validateAnalysis(analysis, depth, { existingProject })

  const updated: AnalysisRecord = {
    ...record,
    analysis,
    issues,
    markdown: renderAnalysisMarkdown(analysis, record.input, record.meta, issues)
  }
  saveHistory(updated)
  return { ok: true, record: updated }
}

// ---------- 供应商测试 ----------

type ProviderContactProtocol = StoredProvider['protocol']

interface ConnectionTestInput {
  protocol: ProviderContactProtocol
  baseUrl: string
  apiKey: string
  model: string
  timeout: number
  headers?: Record<string, string>
  requiresKey: boolean
}

async function runConnectionTest(input: ConnectionTestInput): Promise<ProviderTestResult> {
  if (input.requiresKey && !input.apiKey) return { ok: false, message: '未填写 API Key' }
  if (!input.baseUrl.trim()) return { ok: false, message: '未填写接口地址' }
  if (!input.model.trim()) return { ok: false, message: '未填写模型名称' }

  const startedAt = Date.now()
  try {
    await testConnection({
      protocol: input.protocol,
      baseUrl: input.baseUrl,
      apiKey: input.apiKey,
      model: input.model,
      temperature: 0.1,
      maxTokens: 16,
      timeout: input.timeout,
      headers: input.headers
    })
    return { ok: true, latencyMs: Date.now() - startedAt, model: input.model }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : '连接失败' }
  }
}

export async function testProvider(id: string): Promise<ProviderTestResult> {
  const provider = findProviderById(id)
  if (!provider) return { ok: false, message: '配置不存在' }
  return runConnectionTest({
    protocol: provider.config.protocol,
    baseUrl: provider.config.baseUrl,
    apiKey: provider.apiKey,
    model: provider.config.defaultModel,
    timeout: provider.config.timeout,
    headers: provider.config.headers,
    requiresKey: provider.config.providerType !== 'ollama'
  })
}

/** 使用表单当前值测试（无需先保存），未填 Key 时回退到已保存的 Key */
export async function testProviderDraft(payload: ProviderSavePayload): Promise<ProviderTestResult> {
  const preset = findPreset(payload.providerType)
  const saved = payload.id ? findProviderById(payload.id) : null
  const apiKey = payload.apiKey?.trim() || saved?.apiKey || ''
  const model = payload.defaultModel || payload.models?.[0] || ''

  return runConnectionTest({
    protocol: (payload.protocol as ProviderContactProtocol) ?? preset.protocol,
    baseUrl: payload.baseUrl || preset.baseUrl,
    apiKey,
    model,
    timeout: payload.timeout ?? 180,
    headers: payload.headers,
    requiresKey: preset.requiresKey
  })
}

export async function fetchModels(id: string): Promise<{ models: string[]; error?: string }> {
  const provider = findProviderById(id)
  if (!provider) return { models: [], error: '配置不存在' }

  const base = provider.config.baseUrl.replace(/\/+$/, '')
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }

  if (provider.config.protocol === 'anthropic') {
    headers['x-api-key'] = provider.apiKey
    headers['anthropic-version'] = '2023-06-01'
  } else if (provider.config.protocol === 'gemini') {
    headers['x-goog-api-key'] = provider.apiKey
  } else if (provider.apiKey) {
    headers.Authorization = `Bearer ${provider.apiKey}`
  }

  try {
    const response = await net.fetch(`${base}/models`, { method: 'GET', headers })
    if (!response.ok) return { models: [], error: `获取模型失败（${response.status}）` }

    const payload = (await response.json()) as Record<string, any>
    const list: string[] = []
    if (Array.isArray(payload.data)) {
      for (const item of payload.data) if (typeof item?.id === 'string') list.push(item.id)
    } else if (Array.isArray(payload.models)) {
      for (const item of payload.models) {
        const name = typeof item?.id === 'string' ? item.id : item?.name
        if (typeof name === 'string') list.push(name.replace(/^models\//, ''))
      }
    }
    return { models: Array.from(new Set(list)).sort() }
  } catch (error) {
    return { models: [], error: (error as Error).message }
  }
}

export function listUsage(): UsageRecord[] {
  return usageStore.get().records
}

export {
  getConfigState,
  saveProvider,
  removeProvider,
  setDefaultProvider
}
