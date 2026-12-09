import { z } from 'zod'
import { DIAGRAM_KINDS, TASK_STAGES, TECH_NOTE_KINDS } from './types'

const text = z.string().trim().min(1)
const textArray = z.array(text)

export const ambiguitySchema = z.object({
  point: text,
  options: z.array(text).min(2).max(4),
  impact: text,
  need_confirm_by: z.enum(['老板', '开发', '设计'])
})

export const productRequirementsSchema = z.object({
  scenarios: textArray,
  flow: textArray,
  rules: textArray,
  edge_cases: textArray
})

export const techNoteSchema = z
  .object({
    point: text,
    suggestion: text,
    need_dev_confirm: z.boolean(),
    kind: z.enum(TECH_NOTE_KINDS).default('其他'),
    contract: text.optional()
  })
  .superRefine((note, ctx) => {
    // 接口与数据表没有契约，前后端就无法并行开工，直接判为不合格
    if ((note.kind === '接口' || note.kind === '数据表') && !note.contract?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['contract'],
        message: `${note.kind}类技术要点必须给出 contract：接口写 METHOD 路径 + 入参/出参，数据表写表名 + 字段增删 + 索引`
      })
    }
  })

export const taskSchema = z.object({
  id: text,
  name: text,
  role: z.enum(['前端', '后端', '设计', '测试', '算法']),
  estimate: z.string().trim().regex(/^\d+(\.\d+)?d$/, '估时格式应为 0.5d / 1d / 3d'),
  stage: z.enum(TASK_STAGES),
  critical: z.boolean().default(false),
  depends_on: z.array(z.string()),
  acceptance: text
})

export const analysisSchema = z.object({
  requirement_type: z.enum(['新功能', '优化', '重构', '数据需求', '其他']),
  surface_need: text,
  real_goal: text,
  // 允许为空：用户逐条确认后歧义会减少到 0，结论转入 assumptions
  ambiguities: z.array(ambiguitySchema),
  assumptions: z.array(text),
  product_requirements: productRequirementsSchema,
  acceptance_criteria: textArray,
  tech_notes: z.array(techNoteSchema),
  tasks: z.array(taskSchema),
  hidden_work: textArray,
  risks: textArray,
  next_steps: textArray
})

export const missingInfoSchema = z.object({
  field: text,
  question: text,
  why: text
})

export const diagramSchema = z.object({
  id: text,
  title: text,
  kind: z.enum(DIAGRAM_KINDS),
  mermaid: z.string().trim().min(10)
})

// ---------- 页面说明型原型 ----------
export const prototypeFieldSchema = z.object({
  name: text,
  type: text,
  required: z.boolean().default(false),
  note: text.optional()
})

export const prototypeBlockSchema = z.object({
  name: text,
  purpose: text,
  fields: z.array(prototypeFieldSchema).default([]),
  interactions: z.array(text).default([])
})

export const prototypePageSchema = z.object({
  id: text,
  name: text,
  entry: text,
  goal: text,
  blocks: z.array(prototypeBlockSchema).min(1),
  states: z.array(text).default([])
})

/** 只允许 1-3 个核心页面，避免原型说明膨胀 */
export const prototypeSchema = z.object({
  summary: text,
  pages: z.array(prototypePageSchema).min(1).max(3)
})

export const prototypeResponseSchema = z.object({ prototype: prototypeSchema })

export const modelResponseSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('ok'),
    analysis: analysisSchema,
    diagrams: z.array(diagramSchema).max(6).default([])
  }),
  z.object({
    status: z.literal('insufficient'),
    missing: z.array(missingInfoSchema).min(1),
    reason: text
  })
])

/** 多轮对话的模型响应 */
export const chatResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('answer'), reply: text }),
  z.object({
    status: z.literal('revised'),
    reply: text,
    analysis: analysisSchema,
    diagrams: z.array(diagramSchema).max(6).default([])
  }),
  z.object({
    status: z.literal('insufficient'),
    reply: text,
    missing: z.array(missingInfoSchema).min(1)
  })
])

export type ParsedModelResponse = z.infer<typeof modelResponseSchema>
