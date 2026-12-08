import { describe, expect, it } from 'vitest'
import type { PrototypeSpec, RequirementAnalysis } from '../../src/shared/requirement/types'
import { validateAnalysis } from '../../src/shared/requirement/rules'
import {
  chatResponseSchema,
  modelResponseSchema,
  prototypeResponseSchema
} from '../../src/shared/requirement/schema'
import { renderAnalysisMarkdown, renderPrototypeMarkdown } from '../../src/shared/requirement/markdown'
import { compareVersions } from '../../src/shared/update'

function baseAnalysis(): RequirementAnalysis {
  return {
    requirement_type: '优化',
    surface_need: '优化下单速度',
    real_goal: '[推断] 缩短支付前的等待时间，降低结算页流失',
    ambiguities: [
      {
        point: '快是指哪个环节',
        options: ['接口响应', '页面渲染', '全链路'],
        impact: '影响优化范围与验收口径',
        need_confirm_by: '老板'
      }
    ],
    assumptions: ['暂按接口响应 800ms 内为优化目标'],
    product_requirements: {
      scenarios: ['用户点击提交订单后等待结果'],
      flow: ['点击提交', '后端创建订单', '返回结果并跳转'],
      rules: ['重复提交需幂等'],
      edge_cases: ['超时后提示重试并允许查询订单状态']
    },
    acceptance_criteria: ['提交订单接口 P95 响应时间不超过 800ms', '重复提交同一订单只生成 1 条记录'],
    tech_notes: [],
    tasks: [
      {
        id: 'T1',
        name: '定位下单接口耗时',
        role: '后端',
        estimate: '1d',
        stage: '调研',
        critical: true,
        depends_on: [],
        acceptance: '输出各阶段耗时明细，定位到最慢的 3 个环节'
      },
      {
        id: 'T2',
        name: '优化订单创建 SQL',
        role: '后端',
        estimate: '2d',
        stage: '开发',
        depends_on: ['T1'],
        acceptance: '单条 SQL 执行时间从 500ms 降到 100ms 以内'
      }
    ],
    hidden_work: ['准备压测数据与基线监控'],
    risks: ['优化后仍受第三方支付回调影响'],
    next_steps: ['找老板确认「慢」的具体口径']
  }
}

describe('规则校验 R1-R4', () => {
  it('合规输出无强制问题', () => {
    const issues = validateAnalysis(baseAnalysis(), 'standard')
    expect(issues.filter((i) => i.level === 'error')).toHaveLength(0)
  })

  it('R1：real_goal 未标注 [推断] 时报错', () => {
    const analysis = { ...baseAnalysis(), real_goal: '缩短支付前等待时间' }
    const issues = validateAnalysis(analysis, 'standard')
    expect(issues.some((i) => i.rule === 'R1' && i.level === 'error')).toBe(true)
  })

  it('R2：验收标准含不可测表述时报错', () => {
    const analysis = {
      ...baseAnalysis(),
      acceptance_criteria: ['下单体验良好']
    }
    const issues = validateAnalysis(analysis, 'standard')
    expect(issues.some((i) => i.rule === 'R2' && i.level === 'error')).toBe(true)
  })

  it('R3：任务名含并列动作时报错', () => {
    const analysis = baseAnalysis()
    analysis.tasks[0] = { ...analysis.tasks[0], name: '定位耗时和优化 SQL' }
    const issues = validateAnalysis(analysis, 'standard')
    expect(issues.some((i) => i.rule === 'R3' && i.level === 'error')).toBe(true)
  })

  it('R3：依赖不存在的任务时报错', () => {
    const analysis = baseAnalysis()
    analysis.tasks[1] = { ...analysis.tasks[1], depends_on: ['T9'] }
    const issues = validateAnalysis(analysis, 'standard')
    expect(issues.some((i) => i.rule === 'R3' && i.level === 'error')).toBe(true)
  })

  it('R4：未列隐性工作量时给出提醒', () => {
    const analysis = { ...baseAnalysis(), hidden_work: [] }
    const issues = validateAnalysis(analysis, 'standard')
    expect(issues.some((i) => i.rule === 'R4' && i.level === 'warning')).toBe(true)
  })

  it('老板级歧义超过 3 条时提醒下放执行细节', () => {
    const analysis = baseAnalysis()
    analysis.ambiguities = [1, 2, 3, 4].map((index) => ({
      point: `决策点 ${index}`,
      options: ['A', 'B'],
      impact: '影响范围',
      need_confirm_by: '老板' as const
    }))
    const issues = validateAnalysis(analysis, 'standard')
    expect(issues.some((i) => i.message.includes('超过 3 条'))).toBe(true)
  })

  it('给出估时但没有写前提时提醒', () => {
    const analysis = { ...baseAnalysis(), assumptions: [] }
    const issues = validateAnalysis(analysis, 'standard')
    expect(issues.some((i) => i.message.includes('估时前提'))).toBe(true)
  })

  it('brief 深度不要求任务拆解', () => {
    const analysis = {
      ...baseAnalysis(),
      acceptance_criteria: [],
      tasks: []
    }
    const issues = validateAnalysis(analysis as RequirementAnalysis, 'brief')
    expect(issues.filter((i) => i.level === 'error')).toHaveLength(0)
  })
})

describe('输出契约解析', () => {
  it('接受合法的 ok 响应', () => {
    const payload = { status: 'ok', analysis: baseAnalysis() }
    expect(modelResponseSchema.safeParse(payload).success).toBe(true)
  })

  it('接受信息不足响应', () => {
    const payload = {
      status: 'insufficient',
      missing: [{ field: '目标用户', question: '影响哪类用户？', why: '决定验收口径' }],
      reason: '无法判断对象'
    }
    expect(modelResponseSchema.safeParse(payload).success).toBe(true)
  })

  it('拒绝缺少必填字段的响应', () => {
    expect(modelResponseSchema.safeParse({ status: 'ok' }).success).toBe(false)
  })
})

describe('对话响应契约', () => {
  it('接受纯回答', () => {
    expect(chatResponseSchema.safeParse({ status: 'answer', reply: '因为第 2 条验收标准不可测' }).success).toBe(
      true
    )
  })

  it('接受修订后的完整分析', () => {
    const payload = { status: 'revised', reply: '已收紧验收标准', analysis: baseAnalysis() }
    expect(chatResponseSchema.safeParse(payload).success).toBe(true)
  })

  it('拒绝缺少 analysis 的修订', () => {
    expect(chatResponseSchema.safeParse({ status: 'revised', reply: '已调整' }).success).toBe(false)
  })
})

describe('落地能力校验', () => {
  it('任务缺少阶段时提醒无法排期', () => {
    const analysis = baseAnalysis()
    delete analysis.tasks[0].stage
    const issues = validateAnalysis(analysis, 'standard')
    expect(issues.some((issue) => issue.message.includes('无法排期'))).toBe(true)
  })

  it('依赖更晚阶段的任务时提醒排期倒挂', () => {
    const analysis = baseAnalysis()
    analysis.tasks[0] = { ...analysis.tasks[0], stage: '联调' }
    const issues = validateAnalysis(analysis, 'standard')
    expect(issues.some((issue) => issue.message.includes('倒挂'))).toBe(true)
  })

  it('接口类技术要点缺少契约时提醒', () => {
    const analysis = baseAnalysis()
    analysis.tech_notes = [
      { point: '订单导出接口', suggestion: '新增导出接口', need_dev_confirm: true, kind: '接口' }
    ]
    const issues = validateAnalysis(analysis, 'standard')
    expect(issues.some((issue) => issue.message.includes('契约细节'))).toBe(true)
  })
})

describe('落地信息契约', () => {
  const mindmap = {
    id: 'd1',
    title: '需求全景',
    kind: 'mindmap' as const,
    mermaid: 'mindmap\n  root((下单提速))\n    目标\n      缩短等待'
  }

  it('接受思维导图与带阶段的任务', () => {
    const payload = { status: 'ok', analysis: baseAnalysis(), diagrams: [mindmap] }
    expect(modelResponseSchema.safeParse(payload).success).toBe(true)
  })

  it('拒绝缺少阶段的任务', () => {
    const analysis = baseAnalysis()
    delete analysis.tasks[0].stage
    expect(modelResponseSchema.safeParse({ status: 'ok', analysis }).success).toBe(false)
  })

  it('拒绝接口类要点缺少契约', () => {
    const analysis = {
      ...baseAnalysis(),
      tech_notes: [{ point: '新增导出接口', suggestion: '加接口', need_dev_confirm: true, kind: '接口' }]
    }
    expect(modelResponseSchema.safeParse({ status: 'ok', analysis }).success).toBe(false)
  })
})

describe('原型说明契约', () => {
  const prototype: PrototypeSpec = {
    summary: '覆盖订单导出与导出结果两个页面',
    pages: [
      {
        id: 'P1',
        name: '订单导出',
        entry: '后台-订单列表-导出按钮',
        goal: '按条件导出对账数据',
        blocks: [
          {
            name: '筛选区',
            purpose: '缩小导出范围',
            fields: [{ name: '时间范围', type: '日期区间', required: true, note: '默认近 30 天' }],
            interactions: ['点击导出后按钮置灰并显示进度']
          }
        ],
        states: ['无数据时提示调整筛选条件']
      }
    ]
  }

  it('接受 1-3 个页面的原型说明', () => {
    expect(prototypeResponseSchema.safeParse({ prototype }).success).toBe(true)
  })

  it('拒绝超过 3 个页面', () => {
    const page = prototype.pages[0]
    const result = prototypeResponseSchema.safeParse({
      prototype: { ...prototype, pages: [page, page, page, page] }
    })
    expect(result.success).toBe(false)
  })

  it('拒绝没有区块的页面', () => {
    const result = prototypeResponseSchema.safeParse({
      prototype: { ...prototype, pages: [{ ...prototype.pages[0], blocks: [] }] }
    })
    expect(result.success).toBe(false)
  })

  it('导出 Markdown 含页面清单与字段表', () => {
    const md = renderPrototypeMarkdown(prototype, '订单导出')
    expect(md).toContain('# 原型说明：订单导出')
    expect(md).toContain('## 页面清单')
    expect(md).toContain('| 字段 | 类型 | 必填 | 说明 |')
    expect(md).toContain('状态与异常')
    expect(md).toContain('这是页面说明，不是视觉稿')
  })
})

describe('版本比较', () => {
  it('正确识别版本高低与 v 前缀', () => {
    expect(compareVersions('v0.2.2', '0.2.1')).toBe(1)
    expect(compareVersions('0.2.1', 'v0.2.2')).toBe(-1)
    expect(compareVersions('1.0.0', '1.0')).toBe(0)
    expect(compareVersions('0.10.0', '0.9.9')).toBe(1)
  })
})

describe('Markdown 渲染', () => {
  it('包含关键章节并标注推断', () => {
    const md = renderAnalysisMarkdown(
      baseAnalysis(),
      { raw_requirement: '优化下单速度', depth: 'standard' },
      { durationMs: 1000, attempts: 1 },
      []
    )
    expect(md).toContain('## 一、需求定性')
    expect(md).toContain('[推断]')
    expect(md).toContain('## 五、验收标准')
    expect(md).toContain('| T1 |')
    expect(md).toContain('全部规则校验通过')
  })

  it('先给大纲，再给细节', () => {
    const md = renderAnalysisMarkdown(
      baseAnalysis(),
      { raw_requirement: '优化下单速度', depth: 'standard' },
      { durationMs: 1000, attempts: 1 },
      []
    )
    expect(md.indexOf('## 大纲')).toBeGreaterThan(0)
    expect(md.indexOf('## 大纲')).toBeLessThan(md.indexOf('## 一、需求定性'))
    expect(md).toContain('### 按阶段汇总（排期顺序）')
    expect(md).toContain('| 阶段 | 任务 | 合计估时 | 关键路径 |')
  })

  it('存量模式渲染改造章节与角色汇总', () => {
    const md = renderAnalysisMarkdown(
      baseAnalysis(),
      {
        raw_requirement: '在订单列表增加导出',
        depth: 'standard',
        project_context: {
          projects: [
            { rootPath: '/repo/order-service', role: 'backend', notes: '订单模块在 order-service' },
            { rootPath: '/repo/demo-web', role: 'frontend' }
          ]
        }
      },
      { durationMs: 1000, attempts: 1 },
      []
    )
    expect(md).toContain('### 按角色汇总')
    expect(md).toContain('## 附录：存量项目改造')
    expect(md).toContain('### 后端改造任务')
    expect(md).toContain('order-service')
    expect(md).toContain('前端项目')
  })
})

describe('存量项目改造校验', () => {
  it('缺少前端任务时给出提醒', () => {
    const issues = validateAnalysis(baseAnalysis(), 'standard', { existingProject: true })
    expect(issues.some((issue) => issue.level === 'warning' && issue.message.includes('缺少：前端'))).toBe(true)
  })

  it('未写改造影响范围时给出提醒', () => {
    const issues = validateAnalysis(baseAnalysis(), 'standard', { existingProject: true })
    expect(
      issues.some((issue) => issue.level === 'warning' && issue.message.includes('改造影响范围'))
    ).toBe(true)
  })

  it('前端后端任务齐全且写明影响时不产生相关提醒', () => {
    const analysis: RequirementAnalysis = baseAnalysis()
    analysis.tasks.push({
      id: 'T3',
      name: '改造订单列表页增加导出按钮',
      role: '前端',
      estimate: '1d',
      depends_on: ['T1'],
      acceptance: '订单列表页工具栏出现导出按钮，点击后触发下载'
    })
    analysis.product_requirements.rules.push('改造影响：订单列表页与订单详情页需同步增加导出入口')
    analysis.risks.push('回归风险：订单列表分页与筛选逻辑可能受导出参数影响')

    const issues = validateAnalysis(analysis, 'standard', { existingProject: true })
    expect(issues.filter((issue) => issue.level === 'warning' && issue.message.includes('缺少')).length).toBe(0)
    expect(
      issues.filter((issue) => issue.level === 'warning' && issue.message.includes('改造影响范围')).length
    ).toBe(0)
  })
})
