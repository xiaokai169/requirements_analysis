import type { RequirementAnalysis } from './types'

const MAX_SHOWN_ITEMS = 3

/** 只展示前几项，避免变更摘要太长 */
function shorten(items: string[]): string {
  if (items.length === 0) return ''
  const shown = items.slice(0, MAX_SHOWN_ITEMS).join('、')
  return items.length > MAX_SHOWN_ITEMS ? `${shown} 等 ${items.length} 项` : shown
}

/** 字符串数组差异，返回「新增 / 删除 / 修改」摘要 */
function diffStringList(label: string, before: string[], after: string[]): string | null {
  const beforeSet = new Set(before)
  const afterSet = new Set(after)
  const added = after.filter((item) => !beforeSet.has(item))
  const removed = before.filter((item) => !afterSet.has(item))

  if (added.length === 0 && removed.length === 0) return null
  // 新增与删除数量一致时，按「修改」表述更贴近用户直觉
  if (added.length > 0 && added.length === removed.length) {
    return `${label}：修改 ${shorten(added)}`
  }

  const parts: string[] = []
  if (added.length > 0) parts.push(`新增 ${shorten(added)}`)
  if (removed.length > 0) parts.push(`删除 ${shorten(removed)}`)
  return `${label}：${parts.join('；')}`
}

/** 对象数组差异，按业务键匹配后比较指定字段 */
function diffObjectList<T>(
  label: string,
  before: T[],
  after: T[],
  keyOf: (item: T) => string,
  fields: Array<keyof T>
): string | null {
  const beforeMap = new Map(before.map((item) => [keyOf(item), item]))
  const afterMap = new Map(after.map((item) => [keyOf(item), item]))
  const added: string[] = []
  const removed: string[] = []
  const changed: string[] = []

  for (const [key, item] of afterMap) {
    const previous = beforeMap.get(key)
    if (!previous) {
      added.push(key || '(未命名)')
      continue
    }
    const isChanged = fields.some(
      (field) => JSON.stringify(previous[field]) !== JSON.stringify(item[field])
    )
    if (isChanged) changed.push(key || '(未命名)')
  }
  for (const key of beforeMap.keys()) {
    if (!afterMap.has(key)) removed.push(key || '(未命名)')
  }

  if (added.length === 0 && removed.length === 0 && changed.length === 0) return null

  const parts: string[] = []
  if (added.length > 0) parts.push(`新增 ${shorten(added)}`)
  if (removed.length > 0) parts.push(`删除 ${shorten(removed)}`)
  if (changed.length > 0) parts.push(`修改 ${shorten(changed)}`)
  return `${label}：${parts.join('；')}`
}

/**
 * 比较两版分析，输出人类可读的变更摘要，用于对话后告诉用户「改了哪部分」
 */
export function diffAnalysis(
  before: RequirementAnalysis,
  after: RequirementAnalysis
): string[] {
  const changes: string[] = []

  if (before.surface_need !== after.surface_need) changes.push('表层需求已调整')
  if (before.real_goal !== after.real_goal) changes.push('真实目标已调整')

  const beforePr = before.product_requirements
  const afterPr = after.product_requirements

  const groups: Array<string | null> = [
    diffObjectList('歧义', before.ambiguities, after.ambiguities, (item) => item.point, [
      'impact',
      'need_confirm_by',
      'options'
    ]),
    diffStringList('用户场景', beforePr.scenarios, afterPr.scenarios),
    diffStringList('核心流程', beforePr.flow, afterPr.flow),
    diffStringList('业务规则', beforePr.rules, afterPr.rules),
    diffStringList('异常兜底', beforePr.edge_cases, afterPr.edge_cases),
    diffStringList('验收标准', before.acceptance_criteria, after.acceptance_criteria),
    diffObjectList('技术要点', before.tech_notes, after.tech_notes, (item) => item.point, [
      'suggestion',
      'contract',
      'kind'
    ]),
    diffObjectList('任务', before.tasks, after.tasks, (item) => item.id, [
      'name',
      'role',
      'estimate',
      'stage',
      'acceptance'
    ]),
    diffStringList('假设', before.assumptions, after.assumptions),
    diffStringList('隐性工作量', before.hidden_work, after.hidden_work),
    diffStringList('风险', before.risks, after.risks),
    diffStringList('下一步', before.next_steps, after.next_steps)
  ]

  for (const group of groups) {
    if (group) changes.push(group)
  }

  return changes.slice(0, 10)
}
