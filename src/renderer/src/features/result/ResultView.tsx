import { useMemo, useState } from 'react'
import { marked } from 'marked'
import {
  AlertTriangle,
  CheckCircle2,
  Clipboard,
  Copy,
  Database,
  Download,
  FileJson,
  FileText,
  Globe,
  LayoutTemplate,
  ListChecks,
  Loader2,
  Network,
  PencilLine,
  RefreshCw,
  ShieldAlert,
  Table2,
  Users
} from 'lucide-react'
import type { AnalysisRecord, PrototypeSpec, RequirementAnalysis } from '@shared/requirement/types'
import { DEPTH_LABELS, DIAGRAM_KIND_LABEL, DIAGRAM_KIND_ORDER, TASK_STAGES } from '@shared/requirement/types'
import { renderPrototypeMarkdown, renderTasksCsv, renderTasksMarkdown } from '@shared/requirement/markdown'
import { useAnalysisStore } from '../../stores/analysisStore'
import { useUIStore } from '../../stores/uiStore'
import MermaidView from './MermaidView'

type Tab =
  | 'doc'
  | 'diagrams'
  | 'data'
  | 'tasks'
  | 'deliverables'
  | 'prototype'
  | 'schema'
  | 'edit'
  | 'issues'

/** 结果展示页 */
export default function ResultView({ record }: { record: AnalysisRecord }): JSX.Element {
  const toast = useUIStore((s) => s.toast)
  const reset = useAnalysisStore((s) => s.reset)
  const start = useAnalysisStore((s) => s.start)
  const generatePrototype = useAnalysisStore((s) => s.generatePrototype)
  const prototypeStatus = useAnalysisStore((s) => s.prototypeStatus)
  const generatePrototypeHtml = useAnalysisStore((s) => s.generatePrototypeHtml)
  const openPrototypeHtml = useAnalysisStore((s) => s.openPrototypeHtml)
  const prototypeHtmlStatus = useAnalysisStore((s) => s.prototypeHtmlStatus)
  const saveAnalysis = useAnalysisStore((s) => s.saveAnalysis)
  const [tab, setTab] = useState<Tab>(record.status === 'insufficient' ? 'doc' : 'doc')
  const [rawJsonOpen, setRawJsonOpen] = useState(false)
  const [supplements, setSupplements] = useState<Record<string, string>>({})

  const analysis = record.analysis
  const prototype = record.prototype
  const prototypeHtml = record.prototypeHtml
  const errors = record.issues.filter((issue) => issue.level === 'error')
  const warnings = record.issues.filter((issue) => issue.level === 'warning')

  const html = useMemo(() => {
    // 先转义尖括号，避免模型输出中的 HTML 被当作标签执行
    return marked.parse(record.markdown.replace(/</g, '&lt;'), { async: false }) as string
  }, [record.markdown])

  // 配图按「大纲 → 主流程 → 细节」排序，读者先看全貌
  const sortedDiagrams = useMemo(
    () =>
      [...(record.diagrams ?? [])].sort(
        (a, b) => DIAGRAM_KIND_ORDER[a.kind] - DIAGRAM_KIND_ORDER[b.kind]
      ),
    [record.diagrams]
  )

  // 任务按阶段归组，这是排期与并行开发的主视图
  const stageGroups = useMemo(() => {
    const tasks = analysis?.tasks ?? []
    return TASK_STAGES.filter((stage) => tasks.some((task) => task.stage === stage)).map((stage) => {
      const list = tasks.filter((task) => task.stage === stage)
      return {
        stage,
        tasks: list,
        total: list.reduce((sum, task) => sum + Number.parseFloat(task.estimate), 0),
        critical: list.filter((task) => task.critical).length
      }
    })
  }, [analysis])

  // 按角色分组，便于直接分配给前端/后端负责人
  const groupedTasks = useMemo(() => {
    const tasks = analysis?.tasks ?? []
    const map = new Map<string, typeof tasks>()
    for (const task of tasks) {
      const list = map.get(task.role) ?? []
      list.push(task)
      map.set(task.role, list)
    }
    return ['后端', '前端', '设计', '测试', '算法']
      .filter((role) => map.has(role))
      .map((role) => {
        const list = map.get(role) ?? []
        return {
          role,
          tasks: list,
          total: list.reduce((sum, task) => sum + Number.parseFloat(task.estimate), 0)
        }
      })
  }, [analysis])

  const copy = async (text: string, label: string) => {
    await window.agent.app.copyText(text)
    toast('success', `已复制${label}`)
  }

  const exportText = async (content: string, name: string, filters: Array<{ name: string; extensions: string[] }>) => {
    const result = await window.agent.export.text(content, name, filters)
    if (result) toast('success', '已导出', result.path)
  }

  const safeName = (analysis?.surface_need ?? '需求分析').replace(/[\\/:*?"<>|]/g, '_').slice(0, 30)

  /** 在当前页补齐信息后直接重新分析，不跳回输入页 */
  const supplementText = (record.missing ?? [])
    .map((item) => {
      const value = (supplements[item.field] ?? '').trim()
      return value ? `- ${item.field}：${value}` : ''
    })
    .filter(Boolean)
    .join('\n')

  const handleSupplement = (): void => {
    if (!supplementText) {
      toast('info', '至少补充一项再重新分析')
      return
    }
    start({
      ...record.input,
      raw_requirement: `${record.input.raw_requirement}\n\n【补充信息】\n${supplementText}`
    })
  }

  // ---------- 信息不足 ----------
  if (record.status === 'insufficient') {
    return (
      <div className="h-full overflow-y-auto px-8 py-8">
        <div className="mx-auto max-w-[820px]">
          <div className="rounded-xl border border-warning/40 bg-warning-soft/40 p-4">
            <div className="flex items-start gap-2">
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warning" />
              <div>
                <h2 className="text-[14px] font-semibold text-content">需求信息不足，暂不生成分析</h2>
                <p className="mt-1 text-[12px] leading-5 text-content-muted">{record.reason}</p>
              </div>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-line bg-surface">
            <div className="border-b border-line px-4 py-2.5 text-[12px] font-medium">
              需要你补充以下信息
            </div>
            <div className="divide-y divide-line">
              {(record.missing ?? []).map((item, index) => (
                <div key={item.field} className="flex gap-3 px-4 py-3">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-muted text-[10px] text-content-muted">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12px] font-medium text-content">{item.question}</div>
                    <div className="mt-0.5 text-[11px] leading-4 text-content-muted">
                      为什么需要：{item.why}
                    </div>
                    <textarea
                      className="mt-2 h-[60px] w-full resize-none rounded-md border border-line bg-surface-muted px-2.5 py-2 text-[12px] leading-5 text-content outline-none focus:border-accent"
                      placeholder="在这里直接补充，不用离开本页"
                      value={supplements[item.field] ?? ''}
                      onChange={(e) =>
                        setSupplements((prev) => ({ ...prev, [item.field]: e.target.value }))
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-line bg-surface p-4">
            <div className="mb-1.5 text-[11px] text-content-muted">你的原始需求</div>
            <p className="whitespace-pre-wrap text-[12px] leading-5 text-content">
              {record.input.raw_requirement}
            </p>
          </div>

          <div className="mt-4 flex justify-end gap-2">
            <button
              className="rounded-md border border-line px-3 py-2 text-[12px] text-content-muted hover:text-content"
              onClick={reset}
            >
              返回输入页修改原文
            </button>
            <button
              className="flex items-center gap-1.5 rounded-md bg-accent px-3 py-2 text-[12px] font-medium text-white hover:opacity-90 disabled:opacity-40"
              disabled={!supplementText}
              onClick={handleSupplement}
            >
              <PencilLine size={13} />
              补充并重新分析
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (!analysis) {
    return (
      <div className="flex h-full items-center justify-center text-[12px] text-content-muted">
        结果为空
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      {/* 摘要头 */}
      <div className="shrink-0 border-b border-line bg-surface px-6 py-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
              <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] text-accent">
                {analysis.requirement_type}
              </span>
              <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] text-content-muted">
                {DEPTH_LABELS[record.input.depth ?? 'standard']}
              </span>
              {record.input.project_context?.projects?.length ? (
                <span className="rounded bg-success/15 px-1.5 py-0.5 text-[10px] text-success">
                  存量改造 · {record.input.project_context.projects.length} 个项目
                </span>
              ) : null}
              {(() => {
                const count = analysis.ambiguities.filter((item) => item.need_confirm_by === '老板').length
                if (count === 0) return null
                return (
                  <button
                    className="rounded bg-warning/15 px-1.5 py-0.5 text-[10px] text-warning hover:opacity-80"
                    title="跳到需要你决策的事项"
                    onClick={() => setTab('doc')}
                  >
                    需你拍板 {count} 项
                  </button>
                )
              })()}
              {record.meta.model && (
                <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] text-content-muted">
                  {record.meta.model}
                </span>
              )}
              <span className="text-[10px] text-content-muted">
                {Math.round(record.meta.durationMs / 1000)}s · {record.meta.attempts} 轮
              </span>
            </div>
            <h2 className="text-[15px] font-semibold leading-6 text-content">{analysis.surface_need}</h2>
            <p className="mt-1 text-[12px] leading-5 text-content-muted">
              <span className="rounded bg-warning-soft px-1 py-0.5 text-warning">真实目标</span>{' '}
              {analysis.real_goal}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
            <button
              className="flex items-center gap-1 rounded-md border border-line px-2 py-1.5 text-[11px] text-content-muted hover:border-line-strong hover:text-content"
              onClick={() => copy(record.markdown, ' Markdown')}
            >
              <Clipboard size={12} />
              复制文档
            </button>
            <button
              className="flex items-center gap-1 rounded-md border border-line px-2 py-1.5 text-[11px] text-content-muted hover:border-line-strong hover:text-content"
              onClick={() => copy(JSON.stringify(analysis, null, 2), ' JSON')}
            >
              <Copy size={12} />
              复制 JSON
            </button>
            <button
              className="flex items-center gap-1 rounded-md border border-line px-2 py-1.5 text-[11px] text-content-muted hover:border-line-strong hover:text-content"
              onClick={() => exportText(record.markdown, `${safeName}.md`, [{ name: 'Markdown', extensions: ['md'] }])}
            >
              <Download size={12} />
              导出 MD
            </button>
            <button
              className="flex items-center gap-1 rounded-md border border-line px-2 py-1.5 text-[11px] text-content-muted hover:border-line-strong hover:text-content"
              onClick={() =>
                exportText(JSON.stringify(analysis, null, 2), `${safeName}.json`, [
                  { name: 'JSON', extensions: ['json'] }
                ])
              }
            >
              <FileJson size={12} />
              JSON
            </button>
          </div>
        </div>

        {/* 校验条 */}
        <button
          className={`mt-3 flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[11px] ${
            errors.length > 0
              ? 'bg-danger/10 text-danger'
              : warnings.length > 0
                ? 'bg-warning/10 text-warning'
                : 'bg-success/10 text-success'
          }`}
          onClick={() => setTab('issues')}
        >
          {errors.length > 0 || warnings.length > 0 ? (
            <ShieldAlert size={13} />
          ) : (
            <CheckCircle2 size={13} />
          )}
          <span className="flex-1">
            {errors.length > 0
              ? `${errors.length} 项未通过强制校验，${warnings.length} 项提醒`
              : warnings.length > 0
                ? `规则校验通过，有 ${warnings.length} 项提醒`
                : '规则校验全部通过（R1-R4）'}
          </span>
          <span className="opacity-70">查看详情</span>
        </button>

        {/* Tab */}
        <div className="mt-3 flex items-center gap-1">
          {(
            [
              { key: 'doc', label: '文档', icon: <FileText size={12} /> },
              {
                key: 'diagrams',
                label: `图（${record.diagrams?.length ?? 0}）`,
                icon: <Network size={12} />
              },
              { key: 'data', label: '结构化', icon: <FileJson size={12} /> },
              { key: 'tasks', label: '任务拆解', icon: <ListChecks size={12} /> },
              {
                key: 'schema',
                label: `设计表${record.scan_tables?.length ? `（${record.scan_tables.length}）` : ''}`,
                icon: <Database size={12} />
              },
              { key: 'deliverables', label: '交付分工', icon: <Users size={12} /> },
              ...(prototype
                ? [
                    {
                      key: 'prototype' as Tab,
                      label: `原型（${prototype.pages.length} 页）`,
                      icon: <LayoutTemplate size={12} />
                    }
                  ]
                : []),
              { key: 'issues', label: `校验（${record.issues.length}）`, icon: <ShieldAlert size={12} /> }
            ] as Array<{ key: Tab; label: string; icon: JSX.Element }>
          ).map((item) => (
            <button
              key={item.key}
              className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] ${
                tab === item.key
                  ? 'bg-surface-muted text-content'
                  : 'text-content-muted hover:text-content'
              }`}
              onClick={() => setTab(item.key)}
            >
              {item.icon}
              {item.label}
            </button>
          ))}

          {/* 编辑：就地调整中间内容，保存后文档同步更新 */}
          <button
            className="ml-auto flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-[11px] text-content hover:border-accent hover:text-accent"
            onClick={() => setTab('edit')}
            title="就地调整分析内容"
          >
            <PencilLine size={12} />
            编辑
          </button>

          {/* 生成原型：页面说明（先对齐结构） */}
          <button
            className="flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-[11px] text-content hover:border-accent hover:text-accent disabled:opacity-50"
            disabled={prototypeStatus === 'running'}
            onClick={async () => {
              await generatePrototype()
              // 只有生成成功才切过去，失败时留在当前页看提示
              if (useAnalysisStore.getState().current?.prototype) setTab('prototype')
            }}
            title="生成页面说明：页面、区块、字段与交互"
          >
            {prototypeStatus === 'running' ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <LayoutTemplate size={12} />
            )}
            {prototypeStatus === 'running'
              ? '正在生成原型'
              : prototype
                ? '重新生成原型'
                : '生成原型'}
          </button>

          {/* HTML 原型：生成单文件页面，点击直接用默认浏览器打开 */}
          <button
            className="flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-[11px] text-content hover:border-accent hover:text-accent disabled:opacity-50"
            disabled={prototypeHtmlStatus === 'running'}
            onClick={async () => {
              if (prototypeHtml) await openPrototypeHtml()
              else await generatePrototypeHtml()
            }}
            title={prototypeHtml ? '用默认浏览器打开' : '生成单文件 HTML 原型并用浏览器打开'}
          >
            {prototypeHtmlStatus === 'running' ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <Globe size={12} />
            )}
            {prototypeHtmlStatus === 'running'
              ? '正在生成 HTML'
              : prototypeHtml
                ? '打开 HTML 原型'
                : '生成 HTML 原型'}
          </button>

          {prototypeHtml && (
            <button
              className="flex items-center justify-center rounded-md border border-line px-1.5 py-1 text-content-muted hover:border-accent hover:text-accent disabled:opacity-50"
              title="重新生成 HTML 原型"
              disabled={prototypeHtmlStatus === 'running'}
              onClick={() => void generatePrototypeHtml()}
            >
              <RefreshCw size={12} />
            </button>
          )}
        </div>
      </div>

      {/* 内容区 */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        {tab === 'doc' && (
          <div className="mx-auto max-w-[860px]">
            <div className="md-body" dangerouslySetInnerHTML={{ __html: html }} />
          </div>
        )}

        {tab === 'diagrams' && (
          <div className="mx-auto max-w-[1000px] space-y-3">
            {sortedDiagrams.length === 0 ? (
              <div className="rounded-lg border border-line bg-surface p-6 text-center text-[12px] text-content-muted">
                本次没有生成配图。可以在右侧对话里说「先画一张思维导图，再画主流程」让我补上。
              </div>
            ) : (
              <>
                <div className="rounded-lg border border-line bg-surface px-3 py-2 text-[11px] text-content-muted">
                  阅读顺序：{sortedDiagrams.map((diagram) => diagram.title).join(' → ')}
                </div>
                {sortedDiagrams.map((diagram) => (
                  <div key={diagram.id} className="rounded-lg border border-line bg-surface p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[12px] font-medium text-content">{diagram.title}</span>
                      <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] text-content-muted">
                        {DIAGRAM_KIND_LABEL[diagram.kind]}
                      </span>
                    </div>
                    <MermaidView code={diagram.mermaid} id={diagram.id} />
                  </div>
                ))}
              </>
            )}
          </div>
        )}

        {tab === 'data' && (
          <div className="mx-auto max-w-[860px] space-y-3">
            <DataCard title="歧义与待确认" count={analysis.ambiguities.length}>
              <div className="space-y-2">
                {analysis.ambiguities.map((item, index) => (
                  <div key={index} className="rounded-md border border-line bg-surface-muted p-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[12px] font-medium text-content">{item.point}</span>
                      <span className="shrink-0 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] text-accent">
                        找{item.need_confirm_by}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {item.options.map((option) => (
                        <span
                          key={option}
                          className="rounded border border-line px-1.5 py-0.5 text-[10px] text-content-muted"
                        >
                          {option}
                        </span>
                      ))}
                    </div>
                    <p className="mt-1 text-[11px] leading-4 text-content-muted">影响：{item.impact}</p>
                  </div>
                ))}
              </div>
            </DataCard>

            {analysis.assumptions.length > 0 && (
              <DataCard title="本次依赖的假设" count={analysis.assumptions.length}>
                <ul className="space-y-1">
                  {analysis.assumptions.map((item, index) => (
                    <li key={index} className="text-[12px] leading-5 text-content">
                      · {item}
                    </li>
                  ))}
                </ul>
              </DataCard>
            )}

            {(record.input.depth ?? 'standard') !== 'brief' && (
              <DataCard title="产品需求" count={0}>
                <div className="grid grid-cols-2 gap-3">
                  <SubList title="用户场景" items={analysis.product_requirements.scenarios} />
                  <SubList title="核心流程" items={analysis.product_requirements.flow} ordered />
                  <SubList title="业务规则" items={analysis.product_requirements.rules} />
                  <SubList title="异常兜底" items={analysis.product_requirements.edge_cases} />
                </div>
              </DataCard>
            )}

            <DataCard title="验收标准" count={analysis.acceptance_criteria.length}>
              <ul className="space-y-1">
                {analysis.acceptance_criteria.map((item, index) => (
                  <li key={index} className="text-[12px] leading-5 text-content">
                    · {item}
                  </li>
                ))}
              </ul>
            </DataCard>

            {analysis.tech_notes.length > 0 && (
              <DataCard title="技术方案与契约" count={analysis.tech_notes.length}>
                <div className="space-y-2">
                  {analysis.tech_notes.map((note, index) => (
                    <div key={index} className="rounded-md border border-line bg-surface-muted p-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="shrink-0 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] text-accent">
                            {note.kind ?? '其他'}
                          </span>
                          <span className="text-[12px] font-medium text-content">{note.point}</span>
                        </div>
                        {note.need_dev_confirm && (
                          <span className="shrink-0 rounded bg-warning-soft px-1.5 py-0.5 text-[10px] text-warning">
                            需开发确认
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] leading-4 text-content-muted">{note.suggestion}</p>
                      {note.contract?.trim() && (
                        <pre className="mt-1.5 whitespace-pre-wrap rounded border border-line bg-surface px-2 py-1.5 font-mono text-[10px] leading-4 text-content">
                          {note.contract}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              </DataCard>
            )}

            <DataCard title="隐性工作量" count={analysis.hidden_work.length}>
              <ul className="space-y-1">
                {analysis.hidden_work.map((item, index) => (
                  <li key={index} className="text-[12px] leading-5 text-content">
                    · {item}
                  </li>
                ))}
              </ul>
            </DataCard>

            <DataCard title="风险" count={analysis.risks.length}>
              <ul className="space-y-1">
                {analysis.risks.map((item, index) => (
                  <li key={index} className="text-[12px] leading-5 text-content">
                    · {item}
                  </li>
                ))}
              </ul>
            </DataCard>

            <DataCard title="下一步" count={analysis.next_steps.length}>
              <ul className="space-y-1">
                {analysis.next_steps.map((item, index) => (
                  <li key={index} className="text-[12px] leading-5 text-content">
                    · {item}
                  </li>
                ))}
              </ul>
            </DataCard>

            <div>
              <button
                className="text-[11px] text-content-muted hover:text-content"
                onClick={() => setRawJsonOpen((v) => !v)}
              >
                {rawJsonOpen ? '收起原始 JSON' : '查看原始 JSON'}
              </button>
              {rawJsonOpen && (
                <pre className="mt-2 max-h-[360px] overflow-auto rounded-md border border-line bg-surface-muted p-3 text-[11px] leading-5 text-content-muted">
                  {JSON.stringify(analysis, null, 2)}
                </pre>
              )}
            </div>
          </div>
        )}

        {tab === 'tasks' && (
          <div className="mx-auto max-w-[960px]">
            <div className="mb-3 flex items-center justify-between">
              <div className="text-[12px] text-content-muted">
                共 {analysis.tasks.length} 个任务 · 合计{' '}
                {analysis.tasks.reduce((sum, task) => sum + Number.parseFloat(task.estimate), 0)}d
              </div>
              <div className="flex gap-1.5">
                <button
                  className="flex items-center gap-1 rounded-md border border-line px-2 py-1.5 text-[11px] text-content-muted hover:border-line-strong hover:text-content"
                  onClick={() => exportText(renderTasksMarkdown(analysis), `${safeName}-任务.md`, [
                    { name: 'Markdown', extensions: ['md'] }
                  ])}
                >
                  <Table2 size={12} />
                  导出 MD
                </button>
                <button
                  className="flex items-center gap-1 rounded-md border border-line px-2 py-1.5 text-[11px] text-content-muted hover:border-line-strong hover:text-content"
                  onClick={() =>
                    exportText(renderTasksCsv(analysis), `${safeName}-任务.csv`, [
                      { name: 'CSV', extensions: ['csv'] }
                    ])
                  }
                >
                  <Download size={12} />
                  导出 CSV
                </button>
              </div>
            </div>

            {stageGroups.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-1.5">
                {stageGroups.map((group) => (
                  <div
                    key={group.stage}
                    className="flex items-center gap-1.5 rounded-md border border-line bg-surface px-2 py-1"
                  >
                    <span className="text-[11px] font-medium text-content">{group.stage}</span>
                    <span className="text-[10px] text-content-muted">
                      {group.tasks.length} 个 · {group.total}d
                    </span>
                    {group.critical > 0 && (
                      <span className="rounded bg-danger/10 px-1 py-0.5 text-[9px] text-danger">
                        关键 {group.critical}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-4">
              {groupedTasks.map(({ role, tasks, total }) => (
                <div key={role}>
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium text-content">
                      {role}
                    </span>
                    <span className="text-[10px] text-content-muted">
                      {tasks.length} 个 · {total}d
                    </span>
                  </div>
                  <div className="overflow-hidden rounded-lg border border-line">
                    <table className="w-full border-collapse text-[11px]">
                      <thead>
                        <tr className="bg-surface-muted text-left text-content-muted">
                          <th className="px-2 py-2 font-medium">ID</th>
                          <th className="px-2 py-2 font-medium">任务</th>
                          <th className="px-2 py-2 font-medium">阶段</th>
                          <th className="px-2 py-2 font-medium">估时</th>
                          <th className="px-2 py-2 font-medium">依赖</th>
                          <th className="px-2 py-2 font-medium">验收条件</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tasks.map((task) => (
                          <tr key={task.id} className="border-t border-line">
                            <td className="px-2 py-2 text-content-muted">{task.id}</td>
                            <td className="px-2 py-2 text-content">
                              {task.name}
                              {task.critical && (
                                <span className="ml-1.5 rounded bg-danger/10 px-1 py-0.5 text-[9px] text-danger">
                                  关键
                                </span>
                              )}
                            </td>
                            <td className="px-2 py-2 text-content-muted">{task.stage ?? '未分阶段'}</td>
                            <td className="px-2 py-2 text-content-muted">{task.estimate}</td>
                            <td className="px-2 py-2 text-content-muted">
                              {task.depends_on.join(', ') || '-'}
                            </td>
                            <td className="px-2 py-2 leading-5 text-content-muted">{task.acceptance}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
            {analysis.tasks.length === 0 && (
              <p className="mt-4 text-center text-[11px] text-content-muted">
                当前深度不生成任务拆解，切换到「标准」或「完整」后重新分析。
              </p>
            )}
          </div>
        )}

        {tab === 'deliverables' && (
          <div className="mx-auto max-w-[960px]">
            <DeliverablesView analysis={analysis} />
          </div>
        )}

        {tab === 'schema' && (
          <div className="mx-auto max-w-[960px] space-y-3">
            {!record.scan_tables?.length ? (
              <div className="rounded-lg border border-line bg-surface p-6 text-[12px] leading-6 text-content-muted">
                本次没有读取到设计表结构。
                <br />
                在输入页「已有项目」里添加后端项目目录（包含 SQL 建表语句或 Prisma / TypeORM / Django 模型），重新分析后即可看到真实设计表。
              </div>
            ) : (
              <>
                <p className="text-[11px] text-content-muted">
                  共 {record.scan_tables.length} 张设计表，来自项目代码中的建表语句与 ORM 模型
                </p>
                {record.scan_tables.map((table) => (
                  <div key={table.name} className="overflow-hidden rounded-lg border border-line bg-surface">
                    <div className="flex items-center justify-between gap-3 border-b border-line px-3 py-2">
                      <span className="font-mono text-[12px] font-medium text-content">{table.name}</span>
                      <span className="truncate text-[10px] text-content-muted">{table.source}</span>
                    </div>
                    <table className="w-full border-collapse text-[11px]">
                      <thead>
                        <tr className="bg-surface-muted text-left text-content-muted">
                          <th className="px-3 py-1.5 font-medium">字段</th>
                          <th className="px-3 py-1.5 font-medium">类型</th>
                          <th className="px-3 py-1.5 font-medium">主键</th>
                          <th className="px-3 py-1.5 font-medium">可空</th>
                        </tr>
                      </thead>
                      <tbody>
                        {table.columns.map((column) => (
                          <tr key={column.name} className="border-t border-line">
                            <td className="px-3 py-1.5 font-mono text-content">{column.name}</td>
                            <td className="px-3 py-1.5 text-content-muted">{column.type}</td>
                            <td className="px-3 py-1.5 text-content-muted">
                              {column.primaryKey ? '是' : ''}
                            </td>
                            <td className="px-3 py-1.5 text-content-muted">
                              {column.nullable === undefined ? '-' : column.nullable ? '是' : '否'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </>
            )}
          </div>
        )}

        {tab === 'prototype' && (
          <div className="mx-auto max-w-[960px]">
            {!prototype ? (
              <div className="rounded-lg border border-line bg-surface p-6 text-center text-[12px] text-content-muted">
                还没有生成原型。点右上角「生成原型」，会按核心页面输出页面说明与交互。
              </div>
            ) : (
              <>
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] leading-5 text-content-muted">{prototype.summary}</p>
                    <p className="mt-0.5 text-[10px] text-content-muted">
                      共 {prototype.pages.length} 个核心页面 · 这是页面说明，不是视觉稿
                    </p>
                  </div>
                  <button
                    className="flex shrink-0 items-center gap-1 rounded-md border border-line px-2 py-1.5 text-[11px] text-content-muted hover:border-line-strong hover:text-content"
                    onClick={() =>
                      exportText(
                        renderPrototypeMarkdown(prototype, analysis.surface_need),
                        `${safeName}-原型说明.md`,
                        [{ name: 'Markdown', extensions: ['md'] }]
                      )
                    }
                  >
                    <Download size={12} />
                    导出 MD
                  </button>
                </div>
                <PrototypeView prototype={prototype} />
              </>
            )}
          </div>
        )}

        {tab === 'edit' && (
          <AnalysisEditor
            analysis={analysis}
            onCancel={() => setTab('data')}
            onSave={async (next) => {
              const ok = await saveAnalysis(next)
              if (ok) setTab('data')
            }}
          />
        )}

        {tab === 'issues' && (
          <div className="mx-auto max-w-[860px] space-y-2">
            {record.issues.length === 0 ? (
              <div className="flex items-center gap-2 rounded-lg bg-success/10 px-3 py-2.5 text-[12px] text-success">
                <CheckCircle2 size={14} />
                全部规则校验通过：R1 不确定即标注、R2 验收可测、R3 拆解颗粒度、R4 隐性工作量。
              </div>
            ) : (
              record.issues.map((issue, index) => (
                <div
                  key={index}
                  className={`rounded-lg border px-3 py-2.5 ${
                    issue.level === 'error'
                      ? 'border-danger/30 bg-danger/5'
                      : 'border-warning/30 bg-warning/5'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] ${
                        issue.level === 'error'
                          ? 'bg-danger/15 text-danger'
                          : 'bg-warning/15 text-warning'
                      }`}
                    >
                      {issue.rule}
                    </span>
                    <span className="text-[11px] text-content-muted">
                      {issue.level === 'error' ? '强制问题' : '提醒'}
                    </span>
                  </div>
                  <p className="mt-1 text-[12px] leading-5 text-content">{issue.message}</p>
                  {issue.path && (
                    <p className="mt-0.5 font-mono text-[10px] text-content-muted">{issue.path}</p>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/** 按角色分工的交付清单，明确中间每个角色要交出什么 */
function DeliverablesView({ analysis }: { analysis: RequirementAnalysis }): JSX.Element {
  const bossItems = analysis.ambiguities
    .filter((item) => item.need_confirm_by === '老板')
    .map((item) => `拍板：${item.point}`)
  const byRole = (role: string) =>
    analysis.tasks
      .filter((task) => task.role === role)
      .map((task) => `${task.id} ${task.name}${task.stage ? `（${task.stage}）` : ''}`)

  const groups = [
    {
      role: '老板 / 业务方',
      desc: '只需要做决策，不需要看细节',
      items: [...bossItems, '指定最终验收人']
    },
    {
      role: '产品 / 你自己',
      desc: '对外对齐、对内拆解',
      items: [
        '需求文档与配图',
        `验收标准 ${analysis.acceptance_criteria.length} 条`,
        '明确不做什么（范围边界）'
      ]
    },
    {
      role: '设计',
      desc: '页面与状态',
      items: [
        `页面/场景 ${analysis.product_requirements.scenarios.length} 个`,
        `异常与空态 ${analysis.product_requirements.edge_cases.length} 条`,
        '页面结构图'
      ]
    },
    {
      role: '前端',
      desc: '页面与交互实现',
      items: byRole('前端')
    },
    {
      role: '后端',
      desc: '接口与数据',
      items: byRole('后端')
    },
    {
      role: '测试',
      desc: '用例与回归',
      items: [
        `按 ${analysis.acceptance_criteria.length} 条验收标准写用例`,
        `覆盖 ${analysis.product_requirements.edge_cases.length} 条异常场景`,
        '回归范围与影响面'
      ]
    }
  ]

  return (
    <div className="grid grid-cols-2 gap-3">
      {groups.map((group) => (
        <div key={group.role} className="rounded-lg border border-line bg-surface">
          <div className="border-b border-line px-3 py-2">
            <div className="text-[12px] font-medium text-content">{group.role}</div>
            <div className="mt-0.5 text-[10px] text-content-muted">{group.desc}</div>
          </div>
          <div className="p-3">
            {group.items.length === 0 ? (
              <p className="text-[11px] text-content-muted">本需求无该角色任务</p>
            ) : (
              <ul className="space-y-1">
                {group.items.map((item, index) => (
                  <li key={index} className="text-[11px] leading-5 text-content">
                    · {item}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

/** 页面说明型原型：页面 → 区块 → 字段/交互 → 状态 */
function PrototypeView({ prototype }: { prototype: PrototypeSpec }): JSX.Element {
  return (
    <div className="space-y-4">
      {prototype.pages.map((page) => (
        <div key={page.id} className="rounded-lg border border-line bg-surface">
          <div className="border-b border-line px-3 py-2">
            <div className="flex items-center gap-2">
              <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] text-accent">
                {page.id}
              </span>
              <span className="text-[12px] font-medium text-content">{page.name}</span>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[10px] text-content-muted">
              <span>入口：{page.entry}</span>
              <span>目标：{page.goal}</span>
            </div>
          </div>

          <div className="divide-y divide-line">
            {page.blocks.map((block, index) => (
              <div key={`${page.id}-${index}`} className="px-3 py-2.5">
                <div className="text-[11px] font-medium text-content">
                  {index + 1}. {block.name}
                </div>
                <p className="mt-0.5 text-[10px] leading-4 text-content-muted">{block.purpose}</p>

                {block.fields.length > 0 && (
                  <div className="mt-2 overflow-hidden rounded border border-line">
                    <table className="w-full border-collapse text-[10px]">
                      <thead>
                        <tr className="bg-surface-muted text-left text-content-muted">
                          <th className="px-2 py-1.5 font-medium">字段</th>
                          <th className="px-2 py-1.5 font-medium">类型</th>
                          <th className="px-2 py-1.5 font-medium">必填</th>
                          <th className="px-2 py-1.5 font-medium">说明</th>
                        </tr>
                      </thead>
                      <tbody>
                        {block.fields.map((field, fieldIndex) => (
                          <tr key={fieldIndex} className="border-t border-line">
                            <td className="px-2 py-1.5 text-content">{field.name}</td>
                            <td className="px-2 py-1.5 text-content-muted">{field.type}</td>
                            <td className="px-2 py-1.5 text-content-muted">
                              {field.required ? '是' : '否'}
                            </td>
                            <td className="px-2 py-1.5 leading-4 text-content-muted">
                              {field.note || '-'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {block.interactions.length > 0 && (
                  <ul className="mt-1.5 space-y-0.5">
                    {block.interactions.map((item, itemIndex) => (
                      <li key={itemIndex} className="text-[10px] leading-4 text-content-muted">
                        · {item}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>

          {page.states.length > 0 && (
            <div className="border-t border-line bg-surface-muted/40 px-3 py-2">
              <div className="text-[10px] font-medium text-content-muted">状态与异常</div>
              <ul className="mt-1 space-y-0.5">
                {page.states.map((item, itemIndex) => (
                  <li key={itemIndex} className="text-[10px] leading-4 text-content-muted">
                    · {item}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

const editInputClass =
  'w-full rounded-md border border-line bg-surface px-2 py-1.5 text-[12px] text-content outline-none focus:border-accent'
const editAreaClass =
  'w-full resize-none rounded-md border border-line bg-surface px-2 py-1.5 text-[12px] leading-5 text-content outline-none focus:border-accent'
const editSelectClass =
  'rounded-md border border-line bg-surface px-2 py-1 text-[11px] text-content outline-none focus:border-accent'

/** 就地编辑分析内容：深拷贝后编辑，取消不影响原记录 */
function AnalysisEditor({
  analysis,
  onSave,
  onCancel
}: {
  analysis: RequirementAnalysis
  onSave: (next: RequirementAnalysis) => Promise<void> | void
  onCancel: () => void
}): JSX.Element {
  const [draft, setDraft] = useState<RequirementAnalysis>(() => structuredClone(analysis))
  const [saving, setSaving] = useState(false)

  const patch = (next: Partial<RequirementAnalysis>): void =>
    setDraft((prev) => ({ ...prev, ...next }))

  const save = async (): Promise<void> => {
    // 过滤空条目，避免把空字符串写进契约
    const cleaned: RequirementAnalysis = {
      ...draft,
      assumptions: draft.assumptions.map((item) => item.trim()).filter(Boolean),
      acceptance_criteria: draft.acceptance_criteria.map((item) => item.trim()).filter(Boolean),
      hidden_work: draft.hidden_work.map((item) => item.trim()).filter(Boolean),
      risks: draft.risks.map((item) => item.trim()).filter(Boolean),
      next_steps: draft.next_steps.map((item) => item.trim()).filter(Boolean),
      ambiguities: draft.ambiguities
        .map((item) => ({
          ...item,
          point: item.point.trim(),
          impact: item.impact.trim(),
          options: item.options.map((option) => option.trim()).filter(Boolean)
        }))
        .filter((item) => item.point),
      tasks: draft.tasks
        .map((task) => ({ ...task, name: task.name.trim(), acceptance: task.acceptance.trim() }))
        .filter((task) => task.name),
      tech_notes: draft.tech_notes
        .map((note) => ({
          ...note,
          point: note.point.trim(),
          suggestion: note.suggestion.trim(),
          contract: note.contract?.trim() || undefined
        }))
        .filter((note) => note.point)
    }

    setSaving(true)
    try {
      await onSave(cleaned)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-[860px] space-y-3">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 rounded-lg border border-line bg-surface px-3 py-2">
        <span className="text-[11px] text-content-muted">编辑后会重新校验并更新文档，取消不会改动原结果</span>
        <div className="flex shrink-0 gap-1.5">
          <button
            className="rounded-md border border-line px-2.5 py-1 text-[11px] text-content-muted hover:text-content"
            onClick={onCancel}
          >
            取消
          </button>
          <button
            className="rounded-md bg-accent px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50"
            disabled={saving}
            onClick={save}
          >
            {saving ? '保存中…' : '保存修改'}
          </button>
        </div>
      </div>

      <div className="space-y-2 rounded-lg border border-line bg-surface p-3">
        <div>
          <div className="mb-1 text-[11px] text-content-muted">表层需求</div>
          <textarea
            className={`${editAreaClass} min-h-[52px]`}
            value={draft.surface_need}
            onChange={(event) => patch({ surface_need: event.target.value })}
          />
        </div>
        <div>
          <div className="mb-1 text-[11px] text-content-muted">真实目标（保留 [推断] 前缀）</div>
          <textarea
            className={`${editAreaClass} min-h-[52px]`}
            value={draft.real_goal}
            onChange={(event) => patch({ real_goal: event.target.value })}
          />
        </div>
      </div>

      <div className="space-y-3 rounded-lg border border-line bg-surface p-3">
        <StringListEditor label="假设" items={draft.assumptions} onChange={(assumptions) => patch({ assumptions })} />
        <StringListEditor
          label="验收标准"
          items={draft.acceptance_criteria}
          onChange={(acceptance_criteria) => patch({ acceptance_criteria })}
        />
        <StringListEditor label="隐性工作量" items={draft.hidden_work} onChange={(hidden_work) => patch({ hidden_work })} />
        <StringListEditor label="风险" items={draft.risks} onChange={(risks) => patch({ risks })} />
        <StringListEditor label="下一步" items={draft.next_steps} onChange={(next_steps) => patch({ next_steps })} />
      </div>

      <AmbiguityEditor items={draft.ambiguities} onChange={(ambiguities) => patch({ ambiguities })} />
      <TechNoteEditor items={draft.tech_notes} onChange={(tech_notes) => patch({ tech_notes })} />
      <TaskEditor items={draft.tasks} onChange={(tasks) => patch({ tasks })} />
    </div>
  )
}

/** 字符串数组编辑器：验收标准、风险等 */
function StringListEditor({
  label,
  items,
  onChange
}: {
  label: string
  items: string[]
  onChange: (items: string[]) => void
}): JSX.Element {
  return (
    <div>
      <div className="mb-1 text-[11px] text-content-muted">
        {label}（{items.length}）
      </div>
      <div className="space-y-1.5">
        {items.map((item, index) => (
          <div key={index} className="flex items-start gap-1.5">
            <textarea
              className={`${editAreaClass} min-h-[32px] flex-1`}
              value={item}
              onChange={(event) =>
                onChange(items.map((value, i) => (i === index ? event.target.value : value)))
              }
            />
            <button
              className="shrink-0 rounded border border-line px-2 py-1 text-[11px] text-content-muted hover:border-danger hover:text-danger"
              onClick={() => onChange(items.filter((_, i) => i !== index))}
            >
              删除
            </button>
          </div>
        ))}
        <button
          className="rounded border border-dashed border-line px-2 py-1 text-[11px] text-content-muted hover:border-accent hover:text-accent"
          onClick={() => onChange([...items, ''])}
        >
          + 添加
        </button>
      </div>
    </div>
  )
}

type AmbiguityItem = RequirementAnalysis['ambiguities'][number]

/** 歧义编辑器 */
function AmbiguityEditor({
  items,
  onChange
}: {
  items: AmbiguityItem[]
  onChange: (items: AmbiguityItem[]) => void
}): JSX.Element {
  const update = (index: number, patch: Partial<AmbiguityItem>): void =>
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)))

  return (
    <div className="rounded-lg border border-line bg-surface p-3">
      <div className="mb-2 text-[11px] text-content-muted">歧义与待确认（{items.length}）</div>
      <div className="space-y-2">
        {items.map((item, index) => (
          <div key={index} className="space-y-1.5 rounded-md border border-line bg-surface-muted p-2">
            <input
              className={editInputClass}
              placeholder="歧义点"
              value={item.point}
              onChange={(event) => update(index, { point: event.target.value })}
            />
            <input
              className={editInputClass}
              placeholder="影响"
              value={item.impact}
              onChange={(event) => update(index, { impact: event.target.value })}
            />
            <input
              className={editInputClass}
              placeholder="选项，用 / 分隔"
              value={item.options.join(' / ')}
              onChange={(event) =>
                update(index, {
                  options: event.target.value
                    .split('/')
                    .map((option) => option.trim())
                    .filter(Boolean)
                })
              }
            />
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-content-muted">找谁确认</span>
              <select
                className={editSelectClass}
                value={item.need_confirm_by}
                onChange={(event) =>
                  update(index, { need_confirm_by: event.target.value as AmbiguityItem['need_confirm_by'] })
                }
              >
                <option value="老板">老板</option>
                <option value="开发">开发</option>
                <option value="设计">设计</option>
              </select>
              <button
                className="ml-auto rounded border border-line px-2 py-0.5 text-[10px] text-content-muted hover:border-danger hover:text-danger"
                onClick={() => onChange(items.filter((_, i) => i !== index))}
              >
                删除
              </button>
            </div>
          </div>
        ))}
        <button
          className="rounded border border-dashed border-line px-2 py-1 text-[11px] text-content-muted hover:border-accent hover:text-accent"
          onClick={() =>
            onChange([...items, { point: '', options: ['方案 A', '方案 B'], impact: '', need_confirm_by: '开发' }])
          }
        >
          + 添加歧义
        </button>
      </div>
    </div>
  )
}

type TechNoteItem = RequirementAnalysis['tech_notes'][number]

/** 技术要点编辑器：重点调整契约内容 */
function TechNoteEditor({
  items,
  onChange
}: {
  items: TechNoteItem[]
  onChange: (items: TechNoteItem[]) => void
}): JSX.Element {
  const update = (index: number, patch: Partial<TechNoteItem>): void =>
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)))

  return (
    <div className="rounded-lg border border-line bg-surface p-3">
      <div className="mb-2 text-[11px] text-content-muted">技术方案与契约（{items.length}）</div>
      <div className="space-y-2">
        {items.map((item, index) => (
          <div key={index} className="space-y-1.5 rounded-md border border-line bg-surface-muted p-2">
            <div className="flex items-center gap-2">
              <input
                className={editInputClass}
                placeholder="技术要点"
                value={item.point}
                onChange={(event) => update(index, { point: event.target.value })}
              />
              <select
                className={editSelectClass}
                value={item.kind ?? '其他'}
                onChange={(event) => update(index, { kind: event.target.value as TechNoteItem['kind'] })}
              >
                <option value="接口">接口</option>
                <option value="数据表">数据表</option>
                <option value="前端">前端</option>
                <option value="其他">其他</option>
              </select>
            </div>
            <textarea
              className={`${editAreaClass} min-h-[32px]`}
              placeholder="建议"
              value={item.suggestion}
              onChange={(event) => update(index, { suggestion: event.target.value })}
            />
            <textarea
              className={`${editAreaClass} min-h-[44px] font-mono text-[11px]`}
              placeholder="契约：接口写 METHOD 路径 + 入参/出参；数据表写表名 + 字段变更"
              value={item.contract ?? ''}
              onChange={(event) => update(index, { contract: event.target.value })}
            />
            <div className="flex justify-end">
              <button
                className="rounded border border-line px-2 py-0.5 text-[10px] text-content-muted hover:border-danger hover:text-danger"
                onClick={() => onChange(items.filter((_, i) => i !== index))}
              >
                删除
              </button>
            </div>
          </div>
        ))}
        <button
          className="rounded border border-dashed border-line px-2 py-1 text-[11px] text-content-muted hover:border-accent hover:text-accent"
          onClick={() =>
            onChange([
              ...items,
              { point: '', suggestion: '', need_dev_confirm: true, kind: '接口', contract: '' }
            ])
          }
        >
          + 添加技术要点
        </button>
      </div>
    </div>
  )
}

type TaskItem = RequirementAnalysis['tasks'][number]

/** 任务编辑器：阶段、估时、依赖与验收都可调整 */
function TaskEditor({
  items,
  onChange
}: {
  items: TaskItem[]
  onChange: (items: TaskItem[]) => void
}): JSX.Element {
  const update = (index: number, patch: Partial<TaskItem>): void =>
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)))

  return (
    <div className="rounded-lg border border-line bg-surface p-3">
      <div className="mb-2 text-[11px] text-content-muted">任务拆解（{items.length}）</div>
      <div className="space-y-2">
        {items.map((task, index) => (
          <div key={index} className="grid grid-cols-[64px_1fr_84px_76px_84px] items-start gap-1.5 rounded-md border border-line bg-surface-muted p-2">
            <input
              className={editInputClass}
              value={task.id}
              placeholder="ID"
              onChange={(event) => update(index, { id: event.target.value })}
            />
            <input
              className={editInputClass}
              value={task.name}
              placeholder="任务名"
              onChange={(event) => update(index, { name: event.target.value })}
            />
            <select
              className={editSelectClass}
              value={task.role}
              onChange={(event) => update(index, { role: event.target.value as TaskItem['role'] })}
            >
              {(['前端', '后端', '设计', '测试', '算法'] as const).map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
            <input
              className={editInputClass}
              value={task.estimate}
              placeholder="1d"
              onChange={(event) => update(index, { estimate: event.target.value })}
            />
            <select
              className={editSelectClass}
              value={task.stage ?? '开发'}
              onChange={(event) => update(index, { stage: event.target.value as TaskItem['stage'] })}
            >
              {TASK_STAGES.map((stage) => (
                <option key={stage} value={stage}>
                  {stage}
                </option>
              ))}
            </select>
            <input
              className={`${editInputClass} col-span-4`}
              value={task.acceptance}
              placeholder="该任务的验收条件"
              onChange={(event) => update(index, { acceptance: event.target.value })}
            />
            <button
              className="justify-self-end rounded border border-line px-2 py-1 text-[10px] text-content-muted hover:border-danger hover:text-danger"
              onClick={() => onChange(items.filter((_, i) => i !== index))}
            >
              删除
            </button>
          </div>
        ))}
        <button
          className="rounded border border-dashed border-line px-2 py-1 text-[11px] text-content-muted hover:border-accent hover:text-accent"
          onClick={() =>
            onChange([
              ...items,
              {
                id: `T${items.length + 1}`,
                name: '',
                role: '前端',
                estimate: '1d',
                stage: '开发',
                depends_on: [],
                acceptance: ''
              }
            ])
          }
        >
          + 添加任务
        </button>
      </div>
    </div>
  )
}

function DataCard({
  title,
  count,
  children
}: {
  title: string
  count: number
  children: React.ReactNode
}): JSX.Element {  return (
    <div className="rounded-lg border border-line bg-surface">
      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <span className="text-[12px] font-medium text-content">{title}</span>
        {count > 0 && <span className="text-[10px] text-content-muted">{count}</span>}
      </div>
      <div className="p-3">{children}</div>
    </div>
  )
}

function SubList({ title, items, ordered }: { title: string; items: string[]; ordered?: boolean }): JSX.Element {
  return (
    <div>
      <div className="mb-1 text-[10px] font-medium text-content-muted">{title}</div>
      {items.length === 0 ? (
        <p className="text-[11px] text-content-muted">（未生成）</p>
      ) : (
        <ul className="space-y-0.5">
          {items.map((item, index) => (
            <li key={index} className="text-[11px] leading-4 text-content">
              {ordered ? `${index + 1}. ` : '· '}
              {item}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
