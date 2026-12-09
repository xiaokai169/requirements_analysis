import { create } from 'zustand'
import type {
  AnalysisRecord,
  AnalysisStreamEvent,
  ChatMessage,
  ChatStreamEvent,
  RequirementAnalysis,
  RequirementInput
} from '@shared/requirement/types'
import type { HistorySummary } from '@shared/settings'
import { useUIStore } from './uiStore'

type RunStatus = 'idle' | 'running' | 'done' | 'error'

interface AnalysisState {
  status: RunStatus
  stage: string
  received: number
  current: AnalysisRecord | null
  errorMessage: string | null
  requestId: string | null
  history: HistorySummary[]
  lastInput: RequirementInput | null

  /** 多轮对话 */
  messages: ChatMessage[]
  chatStatus: 'idle' | 'running'
  chatStage: string
  chatReceived: number
  chatRequestId: string | null

  /** 原型说明生成状态 */
  prototypeStatus: 'idle' | 'running'
  /** HTML 原型生成状态 */
  prototypeHtmlStatus: 'idle' | 'running'

  start: (input: RequirementInput) => Promise<void>
  cancel: () => void
  handleEvent: (event: AnalysisStreamEvent) => void
  loadHistory: () => Promise<void>
  openRecord: (id: string) => Promise<void>
  removeRecord: (id: string) => Promise<void>
  clearHistory: () => Promise<void>
  reset: () => void
  /** 新建分析：彻底清空上一次的输入与上下文，避免带到新项目 */
  newAnalysis: () => void

  sendMessage: (text: string) => Promise<void>
  cancelChat: () => void
  handleChatEvent: (event: ChatStreamEvent) => void
  /** 确认对话里的一轮改动，写入文档 */
  applyRevision: (messageId: string) => Promise<void>
  /** 放弃对话里的一轮改动，文档保持不变 */
  discardRevision: (messageId: string) => Promise<void>
  /** 生成页面说明型原型 */
  generatePrototype: () => Promise<void>
  /** 生成单文件 HTML 原型，成功后自动用默认浏览器打开 */
  generatePrototypeHtml: () => Promise<void>
  /** 打开已生成的 HTML 原型 */
  openPrototypeHtml: () => Promise<void>
  /** 保存手动编辑后的分析内容，成功返回 true */
  saveAnalysis: (analysis: RequirementAnalysis) => Promise<boolean>
}

export const useAnalysisStore = create<AnalysisState>()((set, get) => ({
  status: 'idle',
  stage: '',
  received: 0,
  current: null,
  errorMessage: null,
  requestId: null,
  history: [],
  lastInput: null,
  messages: [],
  chatStatus: 'idle',
  chatStage: '',
  chatReceived: 0,
  chatRequestId: null,
  prototypeStatus: 'idle',
  prototypeHtmlStatus: 'idle',

  start: async (input) => {
    const requestId = crypto.randomUUID()
    set({
      requestId,
      status: 'running',
      stage: '正在准备',
      received: 0,
      errorMessage: null,
      current: null,
      lastInput: input,
      messages: [],
      chatStatus: 'idle',
      chatStage: '',
      chatReceived: 0,
      chatRequestId: null,
      prototypeStatus: 'idle',
      prototypeHtmlStatus: 'idle'
    })

    try {
      const result = await window.agent.requirement.analyze(input, requestId)
      if (!result.started) {
        set({ status: 'error', errorMessage: result.error ?? '无法发起分析' })
      }
    } catch (error) {
      set({ status: 'error', errorMessage: (error as Error).message })
    }
  },

  cancel: () => {
    const { requestId } = get()
    if (requestId) window.agent.requirement.cancel(requestId)
    set({ status: 'idle', stage: '', requestId: null })
  },

  handleEvent: (event) => {
    const { requestId } = get()
    if (event.requestId !== requestId) return

    switch (event.type) {
      case 'start':
        set({ status: 'running', stage: '正在准备' })
        break
      case 'stage':
        set({ stage: event.stage })
        break
      case 'delta':
        set((s) => ({ received: s.received + event.text.length }))
        break
      case 'done':
        set({
          status: 'done',
          current: event.record,
          requestId: null,
          stage: '',
          received: 0,
          messages: event.record.messages ?? []
        })
        get().loadHistory()
        break
      case 'error':
        set({
          status: 'error',
          errorMessage: event.message,
          requestId: null,
          stage: ''
        })
        break
    }
  },

  loadHistory: async () => {
    const history = await window.agent.history.list()
    set({ history })
  },

  openRecord: async (id) => {
    const record = await window.agent.history.get(id)
    if (!record) {
      useUIStore.getState().toast('error', '记录不存在')
      return
    }
    set({
      current: record,
      status: 'done',
      errorMessage: null,
      lastInput: record.input,
      messages: record.messages ?? [],
      chatStatus: 'idle',
      chatStage: '',
      chatReceived: 0,
      prototypeStatus: 'idle',
      prototypeHtmlStatus: 'idle'
    })
  },

  removeRecord: async (id) => {
    await window.agent.history.remove(id)
    const { current } = get()
    if (current?.id === id) set({ current: null, status: 'idle' })
    await get().loadHistory()
  },

  clearHistory: async () => {
    await window.agent.history.clear()
    set({ history: [], current: null, status: 'idle' })
  },

  reset: () =>
    set({
      status: 'idle',
      current: null,
      errorMessage: null,
      stage: '',
      received: 0,
      messages: [],
      chatStatus: 'idle',
      chatStage: '',
      chatReceived: 0,
      chatRequestId: null,
      prototypeStatus: 'idle',
      prototypeHtmlStatus: 'idle'
    }),

  newAnalysis: () =>
    set({
      status: 'idle',
      current: null,
      errorMessage: null,
      stage: '',
      received: 0,
      requestId: null,
      // 关键：清掉上次输入，输入页才不会带入上一个项目的原文、上下文与项目目录
      lastInput: null,
      messages: [],
      chatStatus: 'idle',
      chatStage: '',
      chatReceived: 0,
      chatRequestId: null,
      prototypeStatus: 'idle',
      prototypeHtmlStatus: 'idle'
    }),

  /** 发送一轮对话 */
  sendMessage: async (text) => {
    const { current, messages, chatStatus } = get()
    if (!current?.analysis || !text.trim() || chatStatus === 'running') return

    const history = messages.slice(-10).map((message) => ({
      role: message.role,
      content: message.content
    }))

    const localUser: ChatMessage = {
      id: `local_${Date.now()}`,
      role: 'user',
      content: text.trim(),
      createdAt: new Date().toISOString()
    }

    const requestId = crypto.randomUUID()
    set({
      chatRequestId: requestId,
      chatStatus: 'running',
      chatStage: '正在理解你的问题',
      chatReceived: 0,
      messages: [...messages, localUser]
    })

    try {
      const result = await window.agent.requirement.chat(
        {
          recordId: current.id,
          message: text.trim(),
          history,
          analysis: current.analysis,
          input: current.input
        },
        requestId
      )
      if (!result.started) {
        set({ chatStatus: 'idle', chatRequestId: null })
        useUIStore.getState().toast('error', '无法发起对话', result.error)
      }
    } catch (error) {
      set({ chatStatus: 'idle', chatRequestId: null })
      useUIStore.getState().toast('error', '对话失败', (error as Error).message)
    }
  },

  cancelChat: () => {
    const { chatRequestId } = get()
    if (chatRequestId) window.agent.requirement.cancelChat(chatRequestId)
    set({ chatStatus: 'idle', chatRequestId: null, chatStage: '' })
  },

  handleChatEvent: (event) => {
    const { chatRequestId, current } = get()
    if (event.requestId !== chatRequestId) return

    if (event.type === 'start') {
      set({ chatStatus: 'running', chatStage: '正在理解你的问题' })
      return
    }
    if (event.type === 'stage') {
      set({ chatStage: event.stage })
      return
    }
    if (event.type === 'delta') {
      set((s) => ({ chatReceived: s.chatReceived + event.text.length }))
      return
    }
    if (event.type === 'error') {
      set({ chatStatus: 'idle', chatRequestId: null, chatStage: '' })
      useUIStore.getState().toast('error', '对话没有完成', event.message)
      return
    }

    // done
    const result = event.result
    const revised = result.status === 'revised'
    // 修订结果先挂在消息里，等用户点「确认使用」才写入文档
    set({
      chatStatus: 'idle',
      chatRequestId: null,
      chatStage: '',
      chatReceived: 0,
      messages: result.messages,
      current: current ? { ...current, messages: result.messages } : current
    })

    if (revised) {
      useUIStore.getState().toast('info', '本轮改动待确认，确认后才会写入文档')
    } else if (result.status === 'insufficient') {
      useUIStore.getState().toast('info', '还需要补充一些信息')
    }
    get().loadHistory()
  },

  /** 确认某轮改动：写入文档并重新渲染 */
  applyRevision: async (messageId) => {
    const { current } = get()
    if (!current) return

    try {
      const result = await window.agent.requirement.applyChatRevision(current.id, messageId)
      if (!result.ok || !result.record) {
        useUIStore.getState().toast('error', '应用改动失败', result.error)
        return
      }
      set({ current: result.record, messages: result.record.messages ?? [] })
      useUIStore.getState().toast('success', '改动已应用到文档')
      get().loadHistory()
    } catch (error) {
      useUIStore.getState().toast('error', '应用改动失败', (error as Error).message)
    }
  },

  /** 放弃某轮改动：文档保持不变 */
  discardRevision: async (messageId) => {
    const { current } = get()
    if (!current) return

    try {
      const result = await window.agent.requirement.discardChatRevision(current.id, messageId)
      if (!result.ok || !result.record) {
        useUIStore.getState().toast('error', '放弃改动失败', result.error)
        return
      }
      set({ current: result.record, messages: result.record.messages ?? [] })
      useUIStore.getState().toast('info', '已放弃本轮改动')
      get().loadHistory()
    } catch (error) {
      useUIStore.getState().toast('error', '放弃改动失败', (error as Error).message)
    }
  },

  /** 生成原型说明：同步等待，成功后把结果写回当前记录 */
  generatePrototype: async () => {
    const { current, prototypeStatus } = get()
    if (!current?.analysis || prototypeStatus === 'running') return

    set({ prototypeStatus: 'running' })
    try {
      const result = await window.agent.requirement.generatePrototype(current.id)
      if (!result.ok || !result.record) {
        set({ prototypeStatus: 'idle' })
        useUIStore.getState().toast('error', '原型生成失败', result.error)
        return
      }
      set({ current: result.record, prototypeStatus: 'idle' })
      useUIStore.getState().toast('success', '原型说明已生成')
      get().loadHistory()
    } catch (error) {
      set({ prototypeStatus: 'idle' })
      useUIStore.getState().toast('error', '原型生成失败', (error as Error).message)
    }
  },

  /** 生成 HTML 原型：成功后自动用默认浏览器打开 */
  generatePrototypeHtml: async () => {
    const { current, prototypeHtmlStatus } = get()
    if (!current?.analysis || prototypeHtmlStatus === 'running') return

    set({ prototypeHtmlStatus: 'running' })
    try {
      const result = await window.agent.requirement.generatePrototypeHtml(current.id)
      if (!result.ok || !result.record) {
        set({ prototypeHtmlStatus: 'idle' })
        useUIStore.getState().toast('error', 'HTML 原型生成失败', result.error)
        return
      }

      set({ current: result.record, prototypeHtmlStatus: 'idle' })
      useUIStore.getState().toast('success', 'HTML 原型已生成，正在用浏览器打开')
      await window.agent.requirement.openPrototypeHtml(result.record.id)
      get().loadHistory()
    } catch (error) {
      set({ prototypeHtmlStatus: 'idle' })
      useUIStore.getState().toast('error', 'HTML 原型生成失败', (error as Error).message)
    }
  },

  /** 用默认浏览器打开已生成的 HTML 原型 */
  openPrototypeHtml: async () => {
    const { current } = get()
    if (!current) return

    try {
      const result = await window.agent.requirement.openPrototypeHtml(current.id)
      if (!result.ok) useUIStore.getState().toast('error', '打开原型失败', result.error)
    } catch (error) {
      useUIStore.getState().toast('error', '打开原型失败', (error as Error).message)
    }
  },

  /** 保存手动编辑后的分析内容 */
  saveAnalysis: async (analysis) => {
    const { current } = get()
    if (!current) return false

    try {
      const result = await window.agent.requirement.updateAnalysis(current.id, analysis)
      if (!result.ok || !result.record) {
        useUIStore.getState().toast('error', '保存失败', result.error)
        return false
      }
      set({ current: result.record })
      useUIStore.getState().toast('success', '修改已保存，文档已同步更新')
      get().loadHistory()
      return true
    } catch (error) {
      useUIStore.getState().toast('error', '保存失败', (error as Error).message)
      return false
    }
  }
}))
