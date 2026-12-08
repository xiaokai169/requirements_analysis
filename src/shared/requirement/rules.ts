import type { Depth, RequirementAnalysis, ValidationIssue } from './types'
import { TASK_STAGES } from './types'

/** R2 禁用词：这些表述无法判断真假 */
const UNTESTABLE_WORDS = [
  '良好',
  '优秀',
  '流畅',
  '友好',
  '合理',
  '尽快',
  '适当',
  '较好',
  '高效',
  '稳定',
  '美观',
  '方便',
  '体验好',
  '体验良好',
  '性能优秀',
  '尽可能',
  '若干',
  '一定程度上',
  '等等',
  '有效提升',
  '明显改善'
]

/** R2 可验证要素：出现其一才认为可被测试 */
const TESTABLE_MARKERS = [
  '显示',
  '返回',
  '跳转',
  '保存',
  '提示',
  '禁止',
  '允许',
  '不超过',
  '不少于',
  '等于',
  '大于',
  '小于',
  '包含',
  '为空',
  '成功',
  '失败',
  '秒',
  '毫秒',
  '次',
  '条',
  '个'
]

/**
 * R1-R4 与深度覆盖度的程序化校验
 * 只做可机械判断的部分，语义质量仍由模型负责
 */
export function validateAnalysis(
  analysis: RequirementAnalysis,
  depth: Depth,
  options: { existingProject?: boolean } = {}
): ValidationIssue[] {
  const issues: ValidationIssue[] = []

  // ---------- R1 不确定即标注 ----------
  if (!analysis.real_goal.includes('[推断]')) {
    issues.push({
      rule: 'R1',
      level: 'error',
      message: 'real_goal 未标注 [推断]，真实目标必须显式声明为推断',
      path: 'real_goal'
    })
  }

  const surface = analysis.surface_need.replace(/\s/g, '')
  const real = analysis.real_goal.replace(/\[推断\]/g, '').replace(/\s/g, '')
  if (surface && surface === real) {
    issues.push({
      rule: 'R1',
      level: 'warning',
      message: '真实目标与表层需求几乎相同，可能没有真正向下推断',
      path: 'real_goal'
    })
  }

  if (analysis.ambiguities.length === 0 && analysis.assumptions.length === 0) {
    issues.push({
      rule: 'R1',
      level: 'warning',
      message: '既没有歧义也没有假设，通常意味着需求未被真正审视',
      path: 'ambiguities'
    })
  }

  // ---------- R2 验收标准可测 ----------
  analysis.acceptance_criteria.forEach((item, index) => {
    const hitWord = UNTESTABLE_WORDS.find((word) => item.includes(word))
    if (hitWord) {
      issues.push({
        rule: 'R2',
        level: 'error',
        message: `验收标准含不可测表述「${hitWord}」：${item}`,
        path: `acceptance_criteria[${index}]`
      })
      return
    }
    const hasMarker = TESTABLE_MARKERS.some((marker) => item.includes(marker)) || /\d/.test(item)
    if (!hasMarker) {
      issues.push({
        rule: 'R2',
        level: 'warning',
        message: `验收标准缺少可观察结果：${item}`,
        path: `acceptance_criteria[${index}]`
      })
    }
  })

  // ---------- R3 拆解颗粒度 ----------
  const taskIds = new Set<string>()
  analysis.tasks.forEach((task, index) => {
    if (taskIds.has(task.id)) {
      issues.push({
        rule: 'R3',
        level: 'error',
        message: `任务 ID 重复：${task.id}`,
        path: `tasks[${index}].id`
      })
    }
    taskIds.add(task.id)

    if (/和|以及|&/.test(task.name)) {
      issues.push({
        rule: 'R3',
        level: 'error',
        message: `任务「${task.name}」包含并列动作，需继续拆分`,
        path: `tasks[${index}].name`
      })
    }

    if (!task.acceptance.trim()) {
      issues.push({
        rule: 'R3',
        level: 'error',
        message: `任务 ${task.id} 缺少独立验收条件`,
        path: `tasks[${index}].acceptance`
      })
    }
  })

  analysis.tasks.forEach((task, index) => {
    for (const dep of task.depends_on) {
      if (!taskIds.has(dep)) {
        issues.push({
          rule: 'R3',
          level: 'error',
          message: `任务 ${task.id} 依赖了不存在的任务 ${dep}`,
          path: `tasks[${index}].depends_on`
        })
      }
    }
  })

  // 阶段：没有阶段就无法排出落地顺序
  const stageOrder = TASK_STAGES.map((stage, index) => ({ stage, index }))
  const stageIndexOf = (stage?: string): number =>
    stageOrder.find((item) => item.stage === stage)?.index ?? -1

  analysis.tasks.forEach((task, index) => {
    if (!task.stage) {
      issues.push({
        rule: 'R3',
        level: 'warning',
        message: `任务 ${task.id} 未标注阶段，无法排期`,
        path: `tasks[${index}].stage`
      })
      return
    }
    for (const dep of task.depends_on) {
      const depTask = analysis.tasks.find((item) => item.id === dep)
      if (depTask?.stage && stageIndexOf(depTask.stage) > stageIndexOf(task.stage)) {
        issues.push({
          rule: 'R3',
          level: 'warning',
          message: `任务 ${task.id}（${task.stage}）依赖了更晚阶段的任务 ${dep}（${depTask.stage}），排期会倒挂`,
          path: `tasks[${index}].depends_on`
        })
      }
    }
  })

  // 技术契约：接口与数据表必须写到能直接开工的程度
  analysis.tech_notes.forEach((note, index) => {
    if ((note.kind === '接口' || note.kind === '数据表') && !note.contract?.trim()) {
      issues.push({
        rule: 'schema',
        level: 'warning',
        message: `技术要点「${note.point}」缺少契约细节，前后端无法并行开工`,
        path: `tech_notes[${index}].contract`
      })
    }
  })

  // ---------- R4 隐性工作量 ----------
  if (analysis.hidden_work.length === 0) {
    issues.push({
      rule: 'R4',
      level: 'warning',
      message: '未列出任何隐性工作量，需确认是否存在数据准备、素材、合规等投入',
      path: 'hidden_work'
    })
  }

  // ---------- 深度覆盖度 ----------
  if (depth !== 'brief') {
    const pr = analysis.product_requirements
    const emptyGroups: string[] = []
    if (pr.scenarios.length === 0) emptyGroups.push('用户场景')
    if (pr.flow.length === 0) emptyGroups.push('核心流程')
    if (pr.rules.length === 0) emptyGroups.push('业务规则')
    if (pr.edge_cases.length === 0) emptyGroups.push('异常兜底')
    if (emptyGroups.length > 0) {
      issues.push({
        rule: 'schema',
        level: 'error',
        message: `${depth} 深度下产品需求不完整，缺少：${emptyGroups.join('、')}`,
        path: 'product_requirements'
      })
    }
    if (analysis.acceptance_criteria.length === 0) {
      issues.push({
        rule: 'schema',
        level: 'error',
        message: `${depth} 深度下必须给出验收标准`,
        path: 'acceptance_criteria'
      })
    }
    if (analysis.tasks.length === 0) {
      issues.push({
        rule: 'schema',
        level: 'error',
        message: `${depth} 深度下必须给出任务拆解`,
        path: 'tasks'
      })
    }
  }

  if (depth === 'full' && analysis.tech_notes.length === 0) {
    issues.push({
      rule: 'schema',
      level: 'error',
      message: 'full 深度下必须给出技术要点',
      path: 'tech_notes'
    })
  }

  // ---------- 输出克制：避免把执行细节全部推给老板 ----------
  const bossAmbiguities = analysis.ambiguities.filter((item) => item.need_confirm_by === '老板')
  if (bossAmbiguities.length > 3) {
    issues.push({
      rule: 'R1',
      level: 'warning',
      message: `标为「老板」确认的歧义有 ${bossAmbiguities.length} 条，超过 3 条；执行细节应下放给开发或设计`,
      path: 'ambiguities'
    })
  }

  if (analysis.next_steps.length === 0) {
    issues.push({
      rule: 'R4',
      level: 'warning',
      message: '没有给出下一步动作，读者不知道先做什么',
      path: 'next_steps'
    })
  }

  if (analysis.tasks.length > 0 && analysis.assumptions.length === 0) {
    issues.push({
      rule: 'R1',
      level: 'warning',
      message: '给出了估时但没有写明估时前提，排期可能不可靠',
      path: 'assumptions'
    })
  }

  // ---------- 存量项目改造模式 ----------
  if (options.existingProject) {
    const roles = new Set(analysis.tasks.map((task) => task.role))
    const missing: string[] = []
    if (!roles.has('前端')) missing.push('前端')
    if (!roles.has('后端')) missing.push('后端')
    if (analysis.tasks.length > 0 && missing.length > 0) {
      issues.push({
        rule: 'R3',
        level: 'warning',
        message: `存量改造模式建议分别拆出前端与后端任务，当前缺少：${missing.join('、')}`,
        path: 'tasks'
      })
    }

    const hasImpact = analysis.product_requirements.rules.some(
      (rule) => rule.includes('改造影响') || rule.includes('影响范围')
    )
    if (!hasImpact && depth !== 'brief') {
      issues.push({
        rule: 'R2',
        level: 'warning',
        message: '未在业务规则中写明改造影响范围（建议以「改造影响：」开头）',
        path: 'product_requirements.rules'
      })
    }

    if (analysis.risks.length === 0) {
      issues.push({
        rule: 'R4',
        level: 'warning',
        message: '存量改造模式应列出回归风险与前后端兼容性风险',
        path: 'risks'
      })
    }
  }

  return issues
}

/** 是否存在阻断性问题（需要触发模型重试或标记失败） */
export function hasBlockingIssue(issues: ValidationIssue[]): boolean {
  return issues.some((issue) => issue.level === 'error')
}
