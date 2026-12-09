import { useEffect, useRef, useState } from 'react'
import { HelpCircle, Loader2, MessageSquare, Send, Square } from 'lucide-react'
import type { AnalysisRecord } from '@shared/requirement/types'
import { useAnalysisStore } from '../../stores/analysisStore'

interface Props {
  record: AnalysisRecord
}

const QUICK_QUESTIONS = ['为什么这样判断？', '验收标准再收紧一些', '把任务拆得更细']

/** 结果页右侧的多轮对话面板 */
export default function ChatPanel({ record }: Props): JSX.Element {
  const messages = useAnalysisStore((s) => s.messages)
  const chatStatus = useAnalysisStore((s) => s.chatStatus)
  const chatStage = useAnalysisStore((s) => s.chatStage)
  const chatReceived = useAnalysisStore((s) => s.chatReceived)
  const sendMessage = useAnalysisStore((s) => s.sendMessage)
  const cancelChat = useAnalysisStore((s) => s.cancelChat)
  const applyRevision = useAnalysisStore((s) => s.applyRevision)
  const discardRevision = useAnalysisStore((s) => s.discardRevision)

  const [input, setInput] = useState('')
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, chatStatus, chatReceived])

  const send = () => {
    const text = input.trim()
    if (!text || chatStatus === 'running') return
    setInput('')
    sendMessage(text)
  }

  const ambiguities = record.analysis?.ambiguities ?? []
  const hasPendingRevision = messages.some((message) => message.pending)
  // 本地暂存的选择：point -> 选中的选项；自定义输入优先于选项
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [customs, setCustoms] = useState<Record<string, string>>({})

  /** 某一项的最终答案：手填内容优先，其次才是勾选的选项 */
  const answerOf = (point: string): string => (customs[point]?.trim() || answers[point] || '').trim()
  const selected = ambiguities.filter((item) => answerOf(item.point).length > 0)
  const selectedCount = selected.length

  /** 点选项只做本地勾选/改选/取消，不直接发送 */
  const toggleAnswer = (point: string, option: string): void => {
    if (chatStatus === 'running') return
    // 选了选项就清掉该项的手填内容，避免两者冲突
    setCustoms((prev) => {
      if (!(point in prev)) return prev
      const next = { ...prev }
      delete next[point]
      return next
    })
    setAnswers((prev) => {
      if (prev[point] === option) {
        const next = { ...prev }
        delete next[point]
        return next
      }
      return { ...prev, [point]: option }
    })
  }

  /** 手动输入答案：清掉该项的选项勾选，避免两者冲突 */
  const setCustomAnswer = (point: string, value: string): void => {
    setCustoms((prev) => ({ ...prev, [point]: value }))
    setAnswers((prev) => {
      if (!(point in prev)) return prev
      const next = { ...prev }
      delete next[point]
      return next
    })
  }

  /** 一键选中每条歧义的第一项，便于快速全部确认 */
  const selectRecommended = (): void => {
    if (chatStatus === 'running') return
    const next: Record<string, string> = {}
    for (const item of ambiguities) {
      if (item.options.length > 0) next[item.point] = item.options[0]
    }
    setCustoms({})
    setAnswers(next)
  }

  /** 把所有已选项合并成一条消息提交，模型据此一次性更新文档 */
  const submitAnswers = (): void => {
    if (chatStatus === 'running' || selectedCount === 0) return
    const lines = selected.map((item, index) => `${index + 1}. 「${item.point}」→ ${answerOf(item.point)}`)
    setAnswers({})
    setCustoms({})
    void sendMessage(
      `我在文档的待确认问题中确认了以下 ${lines.length} 项：\n${lines.join('\n')}\n` +
        `请据此更新分析结果：把这些已确认的歧义从 ambiguities 中移除，结论写入 assumptions，` +
        `并同步调整受影响的业务规则、验收标准与任务；未确认的歧义保持不变。`
    )
  }

  return (
    <aside className="flex w-[360px] shrink-0 flex-col border-l border-line bg-surface">
      <div className="flex h-10 shrink-0 items-center gap-1.5 border-b border-line px-3">
        <MessageSquare size={13} className="text-accent" />
        <span className="text-[12px] font-medium">继续讨论</span>
        <span className="ml-1 truncate text-[10px] text-content-muted">{record.analysis?.surface_need}</span>
      </div>

      <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {messages.length === 0 && (
          <div className="mt-6 text-center">
            <div className="mx-auto mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-accent-soft text-accent">
              <MessageSquare size={17} />
            </div>
            <p className="text-[12px] text-content">有疑问或补充资料，直接说</p>
            <p className="mt-1 px-4 text-[11px] leading-5 text-content-muted">
              我会先判断你是提问还是要改分析：提问只回答，补充资料或要求调整会重写分析结果。
            </p>
          </div>
        )}

        {messages.map((message) =>
          message.role === 'user' ? (
            <div key={message.id} className="flex justify-end">
              <div className="max-w-[88%] rounded-lg rounded-tr-sm bg-accent px-2.5 py-1.5 text-[12px] leading-5 text-white">
                {message.content}
              </div>
            </div>
          ) : (
            <div key={message.id} className="rounded-lg border border-line bg-surface-muted px-2.5 py-2">
              <p className="whitespace-pre-wrap text-[12px] leading-5 text-content">{message.content}</p>

              {message.pending && (
                <div className="mt-1.5 rounded-md border border-warning bg-surface px-2 py-1.5">
                  <div className="text-[10px] font-medium text-warning">本轮改动 · 待确认</div>
                  <ul className="mt-0.5 space-y-0.5">
                    {(message.changes ?? ['分析内容已更新']).map((change, index) => (
                      <li key={index} className="text-[10px] leading-4 text-content">
                        · {change}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-1.5 flex gap-1.5">
                    <button
                      className="rounded bg-accent px-2 py-0.5 text-[10px] text-white hover:opacity-90"
                      onClick={() => void applyRevision(message.id)}
                    >
                      确认使用
                    </button>
                    <button
                      className="rounded border border-line px-2 py-0.5 text-[10px] text-content-muted hover:border-danger hover:text-danger"
                      onClick={() => void discardRevision(message.id)}
                    >
                      放弃
                    </button>
                  </div>
                </div>
              )}

              {!message.pending && message.changes && message.changes.length > 0 && (
                <div className="mt-1.5 rounded-md border border-line bg-surface px-2 py-1.5">
                  <div className="text-[10px] font-medium text-content-muted">
                    {message.revisionState === 'applied' ? '已应用的改动' : '本轮改动'}
                  </div>
                  <ul className="mt-0.5 space-y-0.5">
                    {message.changes.map((change, index) => (
                      <li key={index} className="text-[10px] leading-4 text-content">
                        · {change}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {message.revisionState === 'applied' && (
                <span className="mt-1.5 inline-block rounded bg-success/15 px-1.5 py-0.5 text-[10px] text-success">
                  已应用到文档
                </span>
              )}
              {message.revisionState === 'discarded' && (
                <span className="mt-1.5 inline-block rounded bg-surface px-1.5 py-0.5 text-[10px] text-content-muted">
                  已放弃本次改动
                </span>
              )}
            </div>
          )
        )}

        {chatStatus === 'running' && (
          <div className="flex items-center gap-2 rounded-lg border border-line bg-surface-muted px-2.5 py-2 text-[11px] text-content-muted">
            <Loader2 size={13} className="animate-spin text-accent" />
            {chatStage || '正在思考'}
            {chatReceived > 0 && ` · 已接收 ${chatReceived} 字符`}
          </div>
        )}
      </div>

      {ambiguities.length > 0 && (
        <div className="border-t border-line px-2.5 py-2">
          <div className="mb-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 text-[10px] text-content-muted">
              <HelpCircle size={11} />
              待确认 {ambiguities.length} 项，可勾选或直接输入
            </div>
            <button
              className="shrink-0 rounded border border-line px-1.5 py-0.5 text-[10px] text-content-muted hover:border-accent hover:text-accent disabled:opacity-40"
              disabled={chatStatus === 'running'}
              onClick={selectRecommended}
            >
              全选首项
            </button>
          </div>
          <div className="max-h-[180px] space-y-1.5 overflow-y-auto pr-0.5">
            {ambiguities.map((item, index) => (
              <div key={`${index}-${item.point}`}>
                <div className="line-clamp-2 text-[11px] leading-4 text-content">
                  {index + 1}. {item.point}
                </div>
                <div className="mt-0.5 flex flex-wrap gap-1">
                  {item.options.map((option) => {
                    const active = answers[item.point] === option
                    return (
                      <button
                        key={option}
                        className={`rounded-full border px-1.5 py-0.5 text-[10px] disabled:opacity-40 ${
                          active
                            ? 'border-accent bg-accent text-white'
                            : 'border-line text-content-muted hover:border-accent hover:text-accent'
                        }`}
                        disabled={chatStatus === 'running'}
                        onClick={() => toggleAnswer(item.point, option)}
                      >
                        {option}
                      </button>
                    )
                  })}
                </div>
                <input
                  className="mt-1 w-full rounded border border-line bg-surface-muted px-1.5 py-0.5 text-[10px] leading-4 text-content outline-none placeholder:text-content-muted focus:border-accent disabled:opacity-40"
                  placeholder="都不是？直接输入你的答案"
                  value={customs[item.point] ?? ''}
                  disabled={chatStatus === 'running'}
                  onChange={(e) => setCustomAnswer(item.point, e.target.value)}
                />
              </div>
            ))}
          </div>
          {selectedCount > 0 && (
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className="text-[10px] text-content-muted">已选 {selectedCount} 项</span>
              <button
                className="rounded bg-accent px-2 py-1 text-[10px] text-white hover:opacity-90 disabled:opacity-40"
                disabled={chatStatus === 'running'}
                onClick={submitAnswers}
              >
                提交这 {selectedCount} 项确认
              </button>
            </div>
          )}
        </div>
      )}

      <div className="border-t border-line px-2.5 py-2">
        {hasPendingRevision && (
          <div className="mb-1.5 rounded border border-warning px-1.5 py-0.5 text-[10px] leading-4 text-warning">
            有未确认的改动，继续讨论会取代它
          </div>
        )}
        <div className="mb-1.5 flex flex-wrap gap-1.5">
          {QUICK_QUESTIONS.map((question) => (
            <button
              key={question}
              className="rounded-full border border-line px-2 py-0.5 text-[10px] text-content-muted hover:border-accent hover:text-accent disabled:opacity-40"
              disabled={chatStatus === 'running'}
              onClick={() => sendMessage(question)}
            >
              {question}
            </button>
          ))}
        </div>

        <div className="flex items-end gap-1.5">
          <textarea
            className="h-[56px] flex-1 resize-none rounded-md border border-line bg-surface-muted px-2.5 py-2 text-[12px] leading-5 text-content outline-none focus:border-accent"
            placeholder="提问，或补充资料后让我更新分析（Enter 发送）"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send()
              }
            }}
          />
          {chatStatus === 'running' ? (
            <button
              className="flex h-8 w-8 items-center justify-center rounded-md bg-surface-muted text-danger hover:bg-line"
              title="停止"
              onClick={cancelChat}
            >
              <Square size={13} />
            </button>
          ) : (
            <button
              className="flex h-8 w-8 items-center justify-center rounded-md bg-accent text-white hover:opacity-90 disabled:opacity-40"
              title="发送"
              disabled={!input.trim()}
              onClick={send}
            >
              <Send size={13} />
            </button>
          )}
        </div>
      </div>
    </aside>
  )
}
