import { useState } from 'react'
import { FileSpreadsheet, FolderPlus, Paperclip, Sparkles, Trash2, Wand2 } from 'lucide-react'
import {
  BIZ_DOMAINS,
  CONSTRAINT_PRESETS,
  MAX_REFERENCE_FILES,
  MAX_REFERENCE_FILE_BYTES,
  MIN_REQUIREMENT_LENGTH,
  PRODUCT_FORMS,
  REFERENCE_FILE_EXTENSIONS,
  SAMPLE_REQUIREMENTS
} from '@shared/constants'
import {
  DEPTH_DESCRIPTIONS,
  DEPTH_LABELS,
  type Depth,
  type ProjectEntry,
  type ProjectRole,
  type ReferenceFile
} from '@shared/requirement/types'
import { useAnalysisStore } from '../../stores/analysisStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useUIStore } from '../../stores/uiStore'

const inputClass =
  'w-full rounded-md border border-line bg-surface-muted px-2.5 py-1.5 text-[12px] text-content outline-none focus:border-accent'

const ROLE_OPTIONS: Array<{ value: ProjectRole; label: string }> = [
  { value: 'frontend', label: '前端' },
  { value: 'backend', label: '后端' },
  { value: 'fullstack', label: '全栈' },
  { value: 'auto', label: '未指定' }
]

/** 文件大小展示 */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`
}

/** 需求输入页 */
export default function InputForm(): JSX.Element {
  const settings = useSettingsStore((s) => s.settings)
  const start = useAnalysisStore((s) => s.start)
  const lastInput = useAnalysisStore((s) => s.lastInput)
  const toast = useUIStore((s) => s.toast)

  const [raw, setRaw] = useState(lastInput?.raw_requirement ?? '')
  const [bizDomain, setBizDomain] = useState<string>(lastInput?.context?.biz_domain ?? '')
  const [productForm, setProductForm] = useState<string>(lastInput?.context?.product_form ?? '')
  const [teamSize, setTeamSize] = useState(lastInput?.context?.team_size ?? '')
  const [constraints, setConstraints] = useState<string[]>(lastInput?.context?.constraints ?? [])
  const [customConstraint, setCustomConstraint] = useState('')
  const [depth, setDepth] = useState<Depth>(lastInput?.depth ?? settings.defaultDepth)
  const [advancedOpen, setAdvancedOpen] = useState(false)

  // 已有项目（只记录目录，分析时才读取代码）
  const [projects, setProjects] = useState<ProjectEntry[]>(() =>
    // 历史记录里可能存的是旧结构（无 rootPath），这里过滤掉
    (lastInput?.project_context?.projects ?? []).filter(
      (item) => typeof item?.rootPath === 'string' && item.rootPath.length > 0
    )
  )

  // 参考文件：只记录路径与元数据，分析时才读取内容
  const [referenceFiles, setReferenceFiles] = useState<ReferenceFile[]>(() =>
    (lastInput?.reference_files ?? []).filter(
      (item) => typeof item?.path === 'string' && item.path.length > 0
    )
  )

  // 只有从结果页「返回修改原文」时才回填（lastInput 有值）；新建分析时表单必须为空
  const length = raw.trim().length
  const canSubmit = length > 0

  const submit = async () => {
    if (!canSubmit) return
    if (length < MIN_REQUIREMENT_LENGTH) {
      // 仍提交，由后端返回具体追问清单
      toast('warning', '需求偏短，我会先追问缺失信息')
    }

    await start({
      raw_requirement: raw.trim(),
      context: {
        biz_domain: (bizDomain || undefined) as never,
        product_form: (productForm || undefined) as never,
        team_size: teamSize || undefined,
        constraints: constraints.length ? constraints : undefined
      },
      depth,
      project_context: projects.length > 0 ? { projects } : undefined,
      reference_files: referenceFiles.length > 0 ? referenceFiles : undefined
    })
  }

  /** 添加项目目录：这里只记录路径，不读取任何文件 */
  const addProject = async () => {
    if (!window.agent.project) {
      toast('error', '当前版本不支持添加项目目录，请重启应用后再试')
      return
    }

    try {
      const dir = await window.agent.project.pickDirectory()
      if (!dir) return

      if (projects.some((item) => item.rootPath === dir)) {
        toast('info', '该目录已经添加过了')
        return
      }

      setProjects((prev) => [...prev, { rootPath: dir, role: 'auto' }])
      const name = dir.split(/[\\/]/).filter(Boolean).pop() ?? dir
      toast('success', `已添加 ${name}，开始分析时才会读取代码`)
    } catch (error) {
      toast('error', '添加项目失败', (error as Error).message)
    }
  }

  const updateProject = (index: number, patch: Partial<ProjectEntry>) => {
    setProjects((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)))
  }

  const removeProject = (index: number) => {
    setProjects((prev) => prev.filter((_, i) => i !== index))
  }

  /** 添加参考文件：只记录路径，分析时才读取内容 */
  const addReferenceFiles = async () => {
    if (!window.agent.reference) {
      toast('error', '当前版本不支持参考文件，请重启应用后再试')
      return
    }

    try {
      const picked = await window.agent.reference.pickFiles()
      if (!picked.length) return

      const accepted: ReferenceFile[] = []
      for (const file of picked) {
        const ext = (file.name.split('.').pop() ?? '').toLowerCase()
        if (!(REFERENCE_FILE_EXTENSIONS as readonly string[]).includes(ext)) {
          toast('warning', `${file.name} 格式暂不支持，已跳过`)
          continue
        }
        if (file.size > MAX_REFERENCE_FILE_BYTES) {
          toast('warning', `${file.name} 超过 10MB，已跳过`)
          continue
        }
        // 去重：同一个文件不重复添加
        if ([...referenceFiles, ...accepted].some((item) => item.path === file.path)) continue
        accepted.push(file)
      }

      if (!accepted.length) return
      if (referenceFiles.length + accepted.length > MAX_REFERENCE_FILES) {
        toast('info', `最多添加 ${MAX_REFERENCE_FILES} 个参考文件，多余的已忽略`)
      }
      setReferenceFiles((prev) => [...prev, ...accepted].slice(0, MAX_REFERENCE_FILES))
      toast('success', `已添加 ${accepted.length} 个参考文件，分析时才会读取内容`)
    } catch (error) {
      toast('error', '添加参考文件失败', (error as Error).message)
    }
  }

  const removeReferenceFile = (index: number) => {
    setReferenceFiles((prev) => prev.filter((_, i) => i !== index))
  }

  const toggleConstraint = (value: string) => {
    setConstraints((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value]
    )
  }

  const addCustomConstraint = () => {
    const value = customConstraint.trim()
    if (!value) return
    if (!constraints.includes(value)) setConstraints((prev) => [...prev, value])
    setCustomConstraint('')
  }

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mx-auto max-w-[820px]">
        <div className="mb-6">
          <div className="mb-2 flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-soft text-accent">
              <Sparkles size={16} />
            </span>
            <h1 className="text-[16px] font-semibold text-content">把模糊需求，变成可验收的分析</h1>
          </div>
          <p className="text-[12px] leading-5 text-content-muted">
            粘一段老板、运营或客户的原话。我会先暴露歧义与假设，再给出产品需求、可测试的验收标准和任务拆解——不确定的地方会明确标注，而不是假装确定。
          </p>
          <p className="mt-1 text-[11px] leading-5 text-content-muted">
            每次分析都是独立的：不会带入历史记录或其他项目的代码，除非你在下方主动添加项目目录。
          </p>
        </div>

        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-[12px] font-medium text-content">需求原文</label>
            <span className={`text-[10px] ${length < MIN_REQUIREMENT_LENGTH ? 'text-warning' : 'text-content-muted'}`}>
              {length} 字{length < MIN_REQUIREMENT_LENGTH ? `（建议至少 ${MIN_REQUIREMENT_LENGTH} 字）` : ''}
            </span>
          </div>
          <textarea
            className="h-[168px] w-full resize-none rounded-lg border border-line bg-surface-muted px-3 py-2.5 text-[13px] leading-6 text-content outline-none focus:border-accent"
            placeholder="例如：用户说我们的下单太慢了，能不能优化一下，下周就要上线。"
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') submit()
            }}
          />

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] text-content-muted">示例：</span>
            {SAMPLE_REQUIREMENTS.map((sample) => (
              <button
                key={sample.title}
                className="rounded-full border border-line px-2 py-0.5 text-[10px] text-content-muted hover:border-accent hover:text-accent"
                onClick={() => setRaw(sample.text)}
              >
                {sample.title}
              </button>
            ))}
          </div>

          {/* 已有项目 */}
          <div className="mt-4 rounded-lg border border-line">
            <div className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[12px] text-content">已有项目（可选）</span>
                  {projects.length > 0 && (
                    <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] text-accent">
                      已添加 {projects.length} 个
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-[10px] text-content-muted">
                  只记录目录路径，不会立即读取；点击「开始分析」时才按需求读取相关代码
                </div>
              </div>
              <button
                className="flex shrink-0 items-center gap-1 rounded-md bg-surface-muted px-2.5 py-1.5 text-[11px] text-content hover:opacity-90"
                onClick={addProject}
              >
                <FolderPlus size={12} />
                添加项目目录
              </button>
            </div>

            {projects.length > 0 && (
              <div className="divide-y divide-line border-t border-line">
                {projects.map((entry, index) => {
                  const name = entry.rootPath.split(/[\\/]/).filter(Boolean).pop() ?? entry.rootPath
                  return (
                    <div key={entry.rootPath} className="space-y-2 px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-content">
                          {name}
                        </span>
                        <select
                          className="shrink-0 rounded border border-line bg-surface-muted px-1.5 py-0.5 text-[10px] text-content outline-none focus:border-accent"
                          value={entry.role}
                          onChange={(e) => updateProject(index, { role: e.target.value as ProjectRole })}
                        >
                          {ROLE_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                        <button
                          className="shrink-0 rounded p-1 text-content-muted hover:text-danger"
                          title="移除该项目"
                          onClick={() => removeProject(index)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>

                      <div className="truncate text-[10px] text-content-muted">{entry.rootPath}</div>

                      <input
                        className={inputClass}
                        placeholder="该项目的补充说明，如：订单模块在本仓库 order-service 下"
                        value={entry.notes ?? ''}
                        onChange={(e) => updateProject(index, { notes: e.target.value })}
                      />
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* 参考文件 */}
          <div className="mt-4 rounded-lg border border-line">
            <div className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[12px] text-content">参考文件（可选）</span>
                  {referenceFiles.length > 0 && (
                    <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] text-accent">
                      已添加 {referenceFiles.length} 个
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-[10px] text-content-muted">
                  支持 Excel / CSV / 文本，例如字段说明、数据字典、历史报表；分析时才读取内容
                </div>
              </div>
              <button
                className="flex shrink-0 items-center gap-1 rounded-md bg-surface-muted px-2.5 py-1.5 text-[11px] text-content hover:opacity-90"
                onClick={addReferenceFiles}
              >
                <Paperclip size={12} />
                添加文件
              </button>
            </div>

            {referenceFiles.length > 0 && (
              <div className="divide-y divide-line border-t border-line">
                {referenceFiles.map((file, index) => (
                  <div key={file.path} className="flex items-center gap-2 px-3 py-2">
                    <FileSpreadsheet size={13} className="shrink-0 text-content-muted" />
                    <span className="min-w-0 flex-1 truncate text-[12px] text-content">{file.name}</span>
                    <span className="shrink-0 text-[10px] text-content-muted">{formatSize(file.size)}</span>
                    <button
                      className="shrink-0 rounded p-1 text-content-muted hover:text-danger"
                      title="移除该文件"
                      onClick={() => removeReferenceFile(index)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 可选上下文 */}
          <div className="mt-4 rounded-lg border border-line">
            <button
              className="flex w-full items-center justify-between px-3 py-2 text-[12px] text-content-muted hover:text-content"
              onClick={() => setAdvancedOpen((v) => !v)}
            >
              <span>上下文（可选，补充后分析更准）</span>
              <span className="text-[10px]">{advancedOpen ? '收起' : '展开'}</span>
            </button>

            {advancedOpen && (
              <div className="space-y-3 border-t border-line px-3 py-3">
                <div className="grid grid-cols-3 gap-3">
                  <label className="block">
                    <span className="mb-1 block text-[10px] text-content-muted">业务域</span>
                    <select className={inputClass} value={bizDomain} onChange={(e) => setBizDomain(e.target.value)}>
                      <option value="">未指定</option>
                      {BIZ_DOMAINS.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[10px] text-content-muted">产品形态</span>
                    <select
                      className={inputClass}
                      value={productForm}
                      onChange={(e) => setProductForm(e.target.value)}
                    >
                      <option value="">未指定</option>
                      {PRODUCT_FORMS.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[10px] text-content-muted">团队规模</span>
                    <input
                      className={inputClass}
                      placeholder="如 3 前端 2 后端"
                      value={teamSize}
                      onChange={(e) => setTeamSize(e.target.value)}
                    />
                  </label>
                </div>

                <div>
                  <div className="mb-1.5 text-[10px] text-content-muted">约束条件</div>
                  <div className="flex flex-wrap gap-1.5">
                    {CONSTRAINT_PRESETS.map((item) => (
                      <button
                        key={item}
                        className={`rounded-full border px-2 py-0.5 text-[10px] ${
                          constraints.includes(item)
                            ? 'border-accent bg-accent-soft text-accent'
                            : 'border-line text-content-muted hover:border-line-strong'
                        }`}
                        onClick={() => toggleConstraint(item)}
                      >
                        {item}
                      </button>
                    ))}
                    {constraints
                      .filter((item) => !CONSTRAINT_PRESETS.includes(item))
                      .map((item) => (
                        <button
                          key={item}
                          className="rounded-full border border-accent bg-accent-soft px-2 py-0.5 text-[10px] text-accent"
                          onClick={() => toggleConstraint(item)}
                          title="点击移除"
                        >
                          {item} ×
                        </button>
                      ))}
                  </div>
                  <div className="mt-2 flex gap-1.5">
                    <input
                      className={inputClass}
                      placeholder="自定义约束，回车添加"
                      value={customConstraint}
                      onChange={(e) => setCustomConstraint(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          addCustomConstraint()
                        }
                      }}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 深度 */}
          <div className="mt-4">
            <div className="mb-1.5 text-[11px] text-content-muted">分析深度</div>
            <div className="grid grid-cols-3 gap-2">
              {(['brief', 'standard', 'full'] as Depth[]).map((item) => (
                <button
                  key={item}
                  className={`rounded-lg border p-2.5 text-left transition ${
                    depth === item
                      ? 'border-accent bg-accent-soft'
                      : 'border-line bg-surface-muted hover:border-line-strong'
                  }`}
                  onClick={() => setDepth(item)}
                >
                  <div className="text-[12px] font-medium text-content">{DEPTH_LABELS[item]}</div>
                  <div className="mt-0.5 text-[10px] leading-4 text-content-muted">
                    {DEPTH_DESCRIPTIONS[item]}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-line pt-3">
            <span className="text-[10px] text-content-muted">Ctrl + Enter 快速生成</span>
            <button
              className="flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-[12px] font-medium text-white hover:opacity-90 disabled:opacity-40"
              disabled={!canSubmit}
              onClick={submit}
            >
              <Wand2 size={14} />
              开始分析
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
