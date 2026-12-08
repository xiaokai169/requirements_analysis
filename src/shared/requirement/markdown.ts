import type {
  AnalysisMeta,
  PrototypeSpec,
  RequirementAnalysis,
  RequirementInput,
  ValidationIssue
} from './types'
import { PROJECT_ROLE_LABEL, TASK_STAGES } from './types'

function cell(text: string): string {
  return (text ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ')
}

const DEPTH_TEXT: Record<string, string> = {
  brief: '简报（仅定性 + 歧义）',
  standard: '标准（定性 + 产品需求 + 验收 + 拆解）',
  full: '完整（标准 + 技术要点 + 全量风险）'
}

/** 由结构化结果渲染 Markdown，保证文档与 JSON 完全一致 */
export function renderAnalysisMarkdown(
  analysis: RequirementAnalysis,
  input: RequirementInput,
  meta: AnalysisMeta,
  issues: ValidationIssue[]
): string {
  const depth = input.depth ?? 'standard'
  const lines: string[] = []

  const title = analysis.surface_need.replace(/\n/g, ' ').slice(0, 40)
  lines.push(`# 需求分析：${title}`)
  lines.push('')
  lines.push(
    `> 需求类型：${analysis.requirement_type} ｜ 分析深度：${DEPTH_TEXT[depth]} ｜ 生成时间：${new Date().toLocaleString('zh-CN')}`
  )
  lines.push('')

  // 一页纸：先给结论与决策项，避免读者被细节淹没
  const bossPoints = analysis.ambiguities.filter((item) => item.need_confirm_by === '老板')

  lines.push('## 一句话')
  lines.push('')
  lines.push(analysis.surface_need)
  lines.push('')

  if (bossPoints.length > 0) {
    lines.push(`## 需要你拍板（${bossPoints.length} 项）`)
    lines.push('')
    bossPoints.forEach((item, index) => {
      lines.push(`**${index + 1}. ${item.point}**`)
      lines.push('')
      lines.push(`- 选项：${item.options.join(' / ')}`)
      lines.push(`- 影响：${item.impact}`)
      lines.push('')
    })
  }

  if (analysis.risks.length > 0) {
    lines.push('## 最大风险')
    lines.push('')
    lines.push(analysis.risks[0])
    lines.push('')
  }

  if (analysis.next_steps.length > 0) {
    lines.push('## 建议先做')
    lines.push('')
    analysis.next_steps.slice(0, 3).forEach((item) => lines.push(`- ${item}`))
    lines.push('')
  }

  // 大纲：先给全貌，细节在后面
  const stageCoverage = TASK_STAGES.filter((stage) =>
    analysis.tasks.some((task) => task.stage === stage)
  )
  const contractCount = analysis.tech_notes.filter(
    (note) => note.kind === '接口' || note.kind === '数据表'
  ).length
  const totalEstimate = analysis.tasks.reduce(
    (sum, task) => sum + Number.parseFloat(task.estimate),
    0
  )
  const pr = analysis.product_requirements

  lines.push('## 大纲')
  lines.push('')
  lines.push(`- 定性：${analysis.requirement_type}，${analysis.real_goal.replace(/\[推断\]\s*/, '')}`)
  lines.push(
    `- 待确认：${analysis.ambiguities.length} 项${bossPoints.length > 0 ? `（其中需老板拍板 ${bossPoints.length} 项）` : ''}`
  )
  lines.push(`- 假设：${analysis.assumptions.length} 条`)
  if (depth !== 'brief') {
    lines.push(
      `- 产品需求：场景 ${pr.scenarios.length} / 流程 ${pr.flow.length} / 规则 ${pr.rules.length} / 异常 ${pr.edge_cases.length}`
    )
    lines.push(`- 验收：${analysis.acceptance_criteria.length} 条`)
  }
  if (analysis.tech_notes.length > 0) {
    lines.push(
      `- 技术要点：${analysis.tech_notes.length} 项${contractCount > 0 ? `（其中接口/数据表契约 ${contractCount} 项）` : ''}`
    )
  }
  if (analysis.tasks.length > 0) {
    lines.push(
      `- 任务：${analysis.tasks.length} 个，合计 ${totalEstimate}d${stageCoverage.length > 0 ? `，阶段 ${stageCoverage.join(' → ')}` : ''}`
    )
  }
  lines.push(`- 风险与隐性工作量：风险 ${analysis.risks.length} 条 / 隐性 ${analysis.hidden_work.length} 项`)
  lines.push('')

  // 一、定性
  lines.push('## 一、需求定性')
  lines.push('')
  lines.push(`- **表层需求**：${analysis.surface_need}`)
  lines.push(`- **真实目标**：${analysis.real_goal}`)
  lines.push(`- **需求类型**：${analysis.requirement_type}`)
  lines.push('')

  // 二、歧义（按决策层级分组）
  lines.push('## 二、歧义与待确认')
  lines.push('')
  if (analysis.ambiguities.length === 0) {
    lines.push('本次未识别到明显歧义。')
  } else {
    const others = analysis.ambiguities.filter((item) => item.need_confirm_by !== '老板')

    const renderTable = (items: typeof analysis.ambiguities) => {
      lines.push('| # | 歧义点 | 可选方案 | 影响 | 找谁确认 |')
      lines.push('| --- | --- | --- | --- | --- |')
      items.forEach((item, index) => {
        lines.push(
          `| ${index + 1} | ${cell(item.point)} | ${cell(item.options.join(' / '))} | ${cell(item.impact)} | ${item.need_confirm_by} |`
        )
      })
      lines.push('')
    }

    if (bossPoints.length > 0) {
      lines.push('### 需要你拍板')
      lines.push('')
      renderTable(bossPoints)
    }
    if (others.length > 0) {
      lines.push('### 执行细节（开发/设计可自行确认）')
      lines.push('')
      renderTable(others)
    }
  }
  lines.push('')

  // 三、假设
  lines.push('## 三、本次依赖的假设')
  lines.push('')
  if (analysis.assumptions.length === 0) {
    lines.push('无额外假设。')
  } else {
    analysis.assumptions.forEach((item) => lines.push(`- ${item}`))
  }
  lines.push('')

  if (depth !== 'brief') {
    lines.push('## 四、产品需求')
    lines.push('')
    lines.push('### 4.1 用户场景')
    lines.push('')
    pr.scenarios.forEach((item) => lines.push(`- ${item}`))
    lines.push('')
    lines.push('### 4.2 核心流程')
    lines.push('')
    pr.flow.forEach((item, index) => lines.push(`${index + 1}. ${item}`))
    lines.push('')
    lines.push('### 4.3 业务规则与边界')
    lines.push('')
    pr.rules.forEach((item) => lines.push(`- ${item}`))
    lines.push('')
    lines.push('### 4.4 异常态与兜底')
    lines.push('')
    pr.edge_cases.forEach((item) => lines.push(`- ${item}`))
    lines.push('')

    lines.push('## 五、验收标准')
    lines.push('')
    if (analysis.acceptance_criteria.length === 0) {
      lines.push('（未生成）')
    } else {
      analysis.acceptance_criteria.forEach((item) => lines.push(`- [ ] ${item}`))
    }
    lines.push('')
  }

  const hasTechNotes = analysis.tech_notes.length > 0
  if (hasTechNotes) {
    lines.push('## 六、技术方案（可直接开工）')
    lines.push('')
    lines.push('| 类型 | 技术要点 | 建议 | 契约 | 需开发确认 |')
    lines.push('| --- | --- | --- | --- | --- |')
    analysis.tech_notes.forEach((note) => {
      lines.push(
        `| ${note.kind ?? '其他'} | ${cell(note.point)} | ${cell(note.suggestion)} | ${cell(note.contract ?? '-')} | ${note.need_dev_confirm ? '是' : '否'} |`
      )
    })
    lines.push('')
  }

  if (depth !== 'brief') {
    lines.push(hasTechNotes ? '## 七、任务拆解' : '## 六、任务拆解')
    lines.push('')
    if (analysis.tasks.length === 0) {
      lines.push('（未生成）')
    } else {
      lines.push('| ID | 任务 | 角色 | 阶段 | 估时 | 依赖 | 验收条件 |')
      lines.push('| --- | --- | --- | --- | --- | --- | --- |')
      analysis.tasks.forEach((task) => {
        lines.push(
          `| ${task.id} | ${cell(task.name)} | ${task.role} | ${task.stage ?? '未分阶段'} | ${task.estimate} | ${task.depends_on.join(', ') || '-'} | ${cell(task.acceptance)} |`
        )
      })
      lines.push('')
      lines.push(`> 合计估时：${totalEstimate}d（未含隐性工作量）`)
      lines.push('')

      // 按阶段汇总：这是排期与并行开发的主视图
      const stageGroups = TASK_STAGES.filter((stage) =>
        analysis.tasks.some((task) => task.stage === stage)
      )
      if (stageGroups.length > 0) {
        lines.push('### 按阶段汇总（排期顺序）')
        lines.push('')
        lines.push('| 阶段 | 任务 | 合计估时 | 关键路径 |')
        lines.push('| --- | --- | --- | --- |')
        for (const stage of stageGroups) {
          const tasksInStage = analysis.tasks.filter((task) => task.stage === stage)
          const total = tasksInStage.reduce(
            (sum, task) => sum + Number.parseFloat(task.estimate),
            0
          )
          const critical = tasksInStage.filter((task) => task.critical).map((task) => task.id)
          lines.push(
            `| ${stage} | ${tasksInStage.map((task) => task.id).join('、')} | ${total}d | ${critical.join('、') || '-'} |`
          )
        }
        lines.push('')
      }

      // 按角色汇总，便于直接分配给前端/后端负责人
      const roleGroups = new Map<string, { ids: string[]; total: number }>()
      for (const task of analysis.tasks) {
        const group = roleGroups.get(task.role) ?? { ids: [], total: 0 }
        group.ids.push(task.id)
        group.total += Number.parseFloat(task.estimate)
        roleGroups.set(task.role, group)
      }
      if (roleGroups.size > 0) {
        lines.push('### 按角色汇总')
        lines.push('')
        lines.push('| 角色 | 任务 | 合计估时 |')
        lines.push('| --- | --- | --- |')
        for (const [role, group] of roleGroups) {
          lines.push(`| ${role} | ${group.ids.join('、')} | ${group.total}d |`)
        }
        lines.push('')
      }
    }
    lines.push('')
  }

  lines.push('## 隐性工作量')
  lines.push('')
  if (analysis.hidden_work.length === 0) {
    lines.push('未识别到额外隐性工作量。')
  } else {
    analysis.hidden_work.forEach((item) => lines.push(`- ${item}`))
  }
  lines.push('')

  lines.push('## 风险')
  lines.push('')
  analysis.risks.forEach((item) => lines.push(`- ${item}`))
  lines.push('')

  lines.push('## 下一步')
  lines.push('')
  analysis.next_steps.forEach((item) => lines.push(`- ${item}`))
  lines.push('')

  // 存量项目改造专属章节
  const projectEntries = input.project_context?.projects ?? []
  if (projectEntries.length > 0) {
    lines.push('## 附录：存量项目改造')
    lines.push('')
    lines.push('### 项目概况')
    lines.push('')
    projectEntries.forEach((entry, index) => {
      const name = entry.rootPath.split(/[\\/]/).filter(Boolean).pop() ?? entry.rootPath
      lines.push(`**${index + 1}. ${name}（${PROJECT_ROLE_LABEL[entry.role]}）**`)
      lines.push('')
      lines.push(`- 路径：${entry.rootPath}`)
      if (entry.notes?.trim()) {
        lines.push(`- 说明：${entry.notes.trim()}`)
      }
      lines.push('')
    })

    const backendTasks = analysis.tasks.filter((task) => task.role === '后端')
    const frontendTasks = analysis.tasks.filter((task) => task.role === '前端')
    if (backendTasks.length > 0) {
      lines.push('### 后端改造任务')
      lines.push('')
      backendTasks.forEach((task) => lines.push(`- ${task.id} ${task.name}（${task.estimate}）`))
      lines.push('')
    }
    if (frontendTasks.length > 0) {
      lines.push('### 前端改造任务')
      lines.push('')
      frontendTasks.forEach((task) => lines.push(`- ${task.id} ${task.name}（${task.estimate}）`))
      lines.push('')
    }

    const migrations = analysis.hidden_work.filter((item) =>
      /迁移|清洗|回填|存量数据|历史数据/.test(item)
    )
    if (migrations.length > 0) {
      lines.push('### 数据迁移')
      lines.push('')
      migrations.forEach((item) => lines.push(`- ${item}`))
      lines.push('')
    }

    const regressions = analysis.risks.filter((item) => /回归|兼容|影响|已有|存量/.test(item))
    if (regressions.length > 0) {
      lines.push('### 回归与兼容风险')
      lines.push('')
      regressions.forEach((item) => lines.push(`- ${item}`))
      lines.push('')
    }

    const reusable = [
      ...analysis.assumptions.filter((item) => /复用|沿用|现有/.test(item)),
      ...analysis.product_requirements.rules.filter((item) => /复用|沿用|现有/.test(item))
    ]
    if (reusable.length > 0) {
      lines.push('### 可复用点')
      lines.push('')
      reusable.forEach((item) => lines.push(`- ${item}`))
      lines.push('')
    }
  }

  // 参考文件附录：留下资料出处，便于复核结论依据
  const referenceFiles = input.reference_files ?? []
  if (referenceFiles.length > 0) {
    lines.push('## 附录：参考文件')
    lines.push('')
    referenceFiles.forEach((file, index) => {
      lines.push(`${index + 1}. ${file.name}（${Math.max(1, Math.round(file.size / 1024))}KB）`)
    })
    lines.push('')
  }

  // 规则校验附录
  lines.push('## 附录：规则校验')
  lines.push('')
  if (issues.length === 0) {
    lines.push('全部规则校验通过。')
  } else {
    issues.forEach((issue) => {
      const label = issue.level === 'error' ? '❌' : '⚠️'
      lines.push(`- ${label} [${issue.rule}] ${issue.message}`)
    })
  }
  lines.push('')

  return lines.join('\n')
}

/** 任务清单导出为 Markdown 表格 */
export function renderTasksMarkdown(analysis: RequirementAnalysis): string {
  const lines = [
    `# 任务清单：${analysis.surface_need.slice(0, 30)}`,
    '',
    '| ID | 任务 | 角色 | 阶段 | 估时 | 依赖 | 验收条件 |',
    '| --- | --- | --- | --- | --- | --- | --- |'
  ]
  analysis.tasks.forEach((task) => {
    lines.push(
      `| ${task.id} | ${cell(task.name)} | ${task.role} | ${task.stage ?? '未分阶段'} | ${task.estimate} | ${task.depends_on.join(', ') || '-'} | ${cell(task.acceptance)} |`
    )
  })
  return lines.join('\n')
}

/** 任务清单导出为 CSV，便于导入 Jira / 飞书 */
export function renderTasksCsv(analysis: RequirementAnalysis): string {
  const escape = (value: string) => `"${(value ?? '').replace(/"/g, '""')}"`
  const rows = [['ID', '任务', '角色', '阶段', '估时', '依赖', '验收条件'].map(escape).join(',')]
  for (const task of analysis.tasks) {
    rows.push(
      [
        escape(task.id),
        escape(task.name),
        escape(task.role),
        escape(task.stage ?? ''),
        escape(task.estimate),
        escape(task.depends_on.join(' ')),
        escape(task.acceptance)
      ].join(',')
    )
  }
  return `\uFEFF${rows.join('\r\n')}`
}

/** 原型说明导出为 Markdown：页面清单 + 每个页面的区块/字段/交互/状态 */
export function renderPrototypeMarkdown(prototype: PrototypeSpec, title?: string): string {
  const lines: string[] = []
  lines.push(`# 原型说明${title ? `：${title}` : ''}`)
  lines.push('')
  lines.push(`> 共 ${prototype.pages.length} 个核心页面 ｜ 这是页面说明，不是视觉稿`)
  lines.push('')

  if (prototype.summary.trim()) {
    lines.push(prototype.summary)
    lines.push('')
  }

  lines.push('## 页面清单')
  lines.push('')
  lines.push('| ID | 页面 | 入口 | 目标 |')
  lines.push('| --- | --- | --- | --- |')
  prototype.pages.forEach((page) => {
    lines.push(`| ${page.id} | ${cell(page.name)} | ${cell(page.entry)} | ${cell(page.goal)} |`)
  })
  lines.push('')

  prototype.pages.forEach((page) => {
    lines.push(`## ${page.id} ${page.name}`)
    lines.push('')
    lines.push(`- 入口：${page.entry}`)
    lines.push(`- 目标：${page.goal}`)
    lines.push('')

    page.blocks.forEach((block, index) => {
      lines.push(`### ${index + 1}. ${block.name}`)
      lines.push('')
      lines.push(block.purpose)
      lines.push('')
      if (block.fields.length > 0) {
        lines.push('| 字段 | 类型 | 必填 | 说明 |')
        lines.push('| --- | --- | --- | --- |')
        block.fields.forEach((field) => {
          lines.push(
            `| ${cell(field.name)} | ${cell(field.type)} | ${field.required ? '是' : '否'} | ${cell(field.note ?? '-')} |`
          )
        })
        lines.push('')
      }
      if (block.interactions.length > 0) {
        lines.push('交互：')
        block.interactions.forEach((item, i) => lines.push(`${i + 1}. ${item}`))
        lines.push('')
      }
    })

    if (page.states.length > 0) {
      lines.push('### 状态与异常')
      lines.push('')
      page.states.forEach((item) => lines.push(`- ${item}`))
      lines.push('')
    }
  })

  return lines.join('\n')
}

/** 信息不足时的追问文档 */
export function renderInsufficientMarkdown(
  input: RequirementInput,
  missing: Array<{ field: string; question: string; why: string }>,
  reason: string
): string {
  const lines = [
    '# 需求信息不足，暂无法生成分析',
    '',
    `> 原文：${input.raw_requirement}`,
    '',
    `## 无法分析的原因`,
    '',
    reason,
    '',
    '## 需要你补充的信息',
    '',
    '| # | 需要确认 | 具体问题 | 为什么需要 |',
    '| --- | --- | --- | --- |'
  ]
  missing.forEach((item, index) => {
    lines.push(`| ${index + 1} | ${cell(item.field)} | ${cell(item.question)} | ${cell(item.why)} |`)
  })
  lines.push('')
  lines.push('补充完以上信息后重新生成，即可得到完整的需求分析。')
  return lines.join('\n')
}
