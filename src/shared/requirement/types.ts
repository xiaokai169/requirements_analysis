/**
 * 需求转译契约：输入 / 输出严格按规格定义，不做增删
 */

export type BizDomain = '电商' | '内容' | '工具' | '后台' | '其他'
export type ProductForm = 'App' | '小程序' | 'H5' | 'PC' | '后台系统'
export type Depth = 'brief' | 'standard' | 'full'
export type RequirementType = '新功能' | '优化' | '重构' | '数据需求' | '其他'
export type TaskRole = '前端' | '后端' | '设计' | '测试' | '算法'
export type ConfirmBy = '老板' | '开发' | '设计'

/** 任务阶段：用于排出「先做什么、后做什么」的落地顺序 */
export const TASK_STAGES = ['调研', '设计', '开发', '联调', '测试', '上线'] as const
export type TaskStage = (typeof TASK_STAGES)[number]

/** 技术要点的契约类型：接口与数据表必须写清契约才能并行开工 */
export const TECH_NOTE_KINDS = ['接口', '数据表', '前端', '其他'] as const
export type TechNoteKind = (typeof TECH_NOTE_KINDS)[number]

/** 输入契约 */
export interface RequirementContext {
  biz_domain?: BizDomain
  product_form?: ProductForm
  team_size?: string
  /** 工期/预算/合规等约束 */
  constraints?: string[]
}

/** 扫描得到的项目结构摘要 */
export interface ScanProject {
  path: string
  type: '前端' | '后端' | '全栈' | '其他'
  framework: string
  entry?: string
  fileCount: number
}

export interface ScanRoute {
  method: string
  path: string
  file?: string
  module?: string
}

export interface ScanEntity {
  name: string
  fields: string[]
  file?: string
}

export interface ScanModule {
  name: string
  path: string
  fileCount: number
  kind: 'frontend' | 'backend' | 'shared' | 'unknown'
}

/** 从 SQL / ORM 模型解析出的表结构 */
export interface ScanColumn {
  name: string
  type: string
  nullable?: boolean
  primaryKey?: boolean
}

export interface ScanTable {
  name: string
  /** 来源文件，便于核对 */
  source: string
  columns: ScanColumn[]
}

export interface ProjectSummary {
  rootPath: string
  projectName: string
  scannedAt: string
  projects: ScanProject[]
  frontend: {
    frameworks: string[]
    routes: ScanRoute[]
    pages: string[]
    components: string[]
  }
  backend: {
    frameworks: string[]
    routes: ScanRoute[]
    services: string[]
    entities: ScanEntity[]
  }
  databases: string[]
  infra: string[]
  modules: ScanModule[]
  /** 真实表结构（来自 SQL 建表语句与 ORM 模型） */
  database_tables: ScanTable[]
  stats: { scannedFiles: number; durationMs: number; truncated: boolean; skippedDirs: number }
}

/** 项目在需求中的角色 */
export type ProjectRole = 'frontend' | 'backend' | 'fullstack' | 'auto'

/** 已添加的一个项目目录（仅记录路径，分析时才读取代码） */
export interface ProjectEntry {
  /** 项目根目录 */
  rootPath: string
  /** 前端 / 后端 / 全栈 / 未指定 */
  role: ProjectRole
  /** 用户对该项目的补充说明 */
  notes?: string
}

/** 用户提供的参考文件（Excel / CSV / 文本），分析时读取内容作为事实依据 */
export interface ReferenceFile {
  /** 本地绝对路径 */
  path: string
  /** 文件名，用于展示与引用来源 */
  name: string
  /** 字节数 */
  size: number
}

/** 已有项目上下文（可包含多个目录，如前端仓库 + 后端仓库） */
export interface ProjectContext {
  projects: ProjectEntry[]
}

export interface RequirementInput {
  raw_requirement: string
  context?: RequirementContext
  depth?: Depth
  /** 已有项目：提供后按存量改造模式分析 */
  project_context?: ProjectContext
  /** 参考文件：如字段说明、数据字典、历史报表，分析时读取内容 */
  reference_files?: ReferenceFile[]
}

/** 输出契约（字段固定，不可增删） */
export interface Ambiguity {
  point: string
  options: string[]
  impact: string
  need_confirm_by: ConfirmBy
}

export interface ProductRequirements {
  scenarios: string[]
  flow: string[]
  rules: string[]
  edge_cases: string[]
}

export interface TechNote {
  point: string
  suggestion: string
  need_dev_confirm: boolean
  /** 契约类型：接口/数据表必须给出 contract，否则前后端无法并行开工 */
  kind?: TechNoteKind
  /** 契约细节：接口写 METHOD 路径 + 入参/出参；数据表写表名 + 字段增删 + 索引 */
  contract?: string
}

export interface Task {
  id: string
  name: string
  role: TaskRole
  estimate: string
  /** 所属阶段，按 调研→设计→开发→联调→测试→上线 排序 */
  stage?: TaskStage
  /** 是否关键路径任务 */
  critical?: boolean
  depends_on: string[]
  acceptance: string
}

export interface RequirementAnalysis {
  requirement_type: RequirementType
  surface_need: string
  /** 必须包含 [推断] 标记 */
  real_goal: string
  ambiguities: Ambiguity[]
  assumptions: string[]
  product_requirements: ProductRequirements
  acceptance_criteria: string[]
  tech_notes: TechNote[]
  tasks: Task[]
  hidden_work: string[]
  risks: string[]
  next_steps: string[]
}

/** 原型说明中的字段：用于对齐页面该放什么，不涉及视觉 */
export interface PrototypeField {
  name: string
  /** 文本 / 数字 / 枚举 / 日期 / 图片 / 操作 */
  type: string
  required: boolean
  /** 来源、默认值、校验规则等 */
  note?: string
}

export interface PrototypeBlock {
  name: string
  purpose: string
  fields: PrototypeField[]
  interactions: string[]
}

export interface PrototypePage {
  id: string
  name: string
  /** 入口：从哪个页面/按钮进入 */
  entry: string
  goal: string
  blocks: PrototypeBlock[]
  /** 空态、加载、异常等状态说明 */
  states: string[]
}

/** 页面说明型原型：只描述页面与交互，不生成可打开的界面 */
export interface PrototypeSpec {
  summary: string
  pages: PrototypePage[]
}

/** 已生成的 HTML 原型文件：可直接用默认浏览器打开 */
export interface PrototypeHtmlFile {
  filePath: string
  createdAt: string
  /** 生成时覆盖的页面数 */
  pageCount: number
}

/** 原型相关操作的统一返回结构 */
export interface PrototypeActionResult {
  ok: boolean
  error?: string
  filePath?: string
}

/** 信息不足时返回的追问项 */
export interface MissingInfo {
  field: string
  question: string
  why: string
}

/** 规则校验问题 */
export type RuleId = 'schema' | 'R1' | 'R2' | 'R3' | 'R4'

export interface ValidationIssue {
  rule: RuleId
  level: 'error' | 'warning'
  message: string
  path?: string
}

/** 分析配图：Mermaid 源码。mindmap 是需求大纲，flow 是主流程，其余按需 */
export const DIAGRAM_KINDS = [
  'mindmap',
  'flow',
  'architecture',
  'sequence',
  'er',
  'state',
  'page'
] as const
export type DiagramKind = (typeof DIAGRAM_KINDS)[number]

export interface DiagramSpec {
  id: string
  title: string
  kind: DiagramKind
  mermaid: string
}

export const DIAGRAM_KIND_LABEL: Record<DiagramKind, string> = {
  mindmap: '思维导图（大纲）',
  flow: '业务流程图',
  architecture: '模块架构图',
  sequence: '交互时序图',
  er: '数据模型',
  state: '状态流转',
  page: '页面结构'
}

/** 图的展示顺序：整体流程图优先，其次需求大纲，最后细节图 */
export const DIAGRAM_KIND_ORDER: Record<DiagramKind, number> = {
  flow: 0,
  mindmap: 1,
  architecture: 2,
  sequence: 3,
  er: 4,
  state: 5,
  page: 6
}

/** 会话中的一条消息 */
export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: string
  /** 该轮是否产出了分析改动（尚未写入文档） */
  revised?: boolean
  /** 本轮具体改了哪些部分，用于在对话里体现变更 */
  changes?: string[]
  /** 待确认的新分析：用户点「确认使用」后才会写入文档 */
  pending?: {
    analysis: RequirementAnalysis
    diagrams?: DiagramSpec[]
  }
  /** 待确认改动的最终去向 */
  revisionState?: 'applied' | 'discarded'
}

/** 一次对话请求 */
export interface ChatRequest {
  recordId: string
  message: string
  /** 历史对话（不含本次消息） */
  history: Array<{ role: 'user' | 'assistant'; content: string }>
  /** 当前分析结果 */
  analysis: RequirementAnalysis
  /** 原始输入，供模型参考 */
  input: RequirementInput
}

/** 模型对一轮对话的响应 */
export type ChatReply =
  | { status: 'answer'; reply: string }
  | { status: 'revised'; reply: string; analysis: RequirementAnalysis; diagrams?: DiagramSpec[] }
  | { status: 'insufficient'; reply: string; missing: MissingInfo[] }

/** 一轮对话的最终结果 */
export interface ChatResult {
  recordId: string
  status: ChatReply['status']
  reply: string
  analysis?: RequirementAnalysis
  issues?: ValidationIssue[]
  markdown?: string
  missing?: MissingInfo[]
  diagrams?: DiagramSpec[]
  messages: ChatMessage[]
}

export type ChatStreamEvent =
  | { type: 'start'; requestId: string }
  | { type: 'stage'; requestId: string; stage: string }
  | { type: 'delta'; requestId: string; text: string }
  | { type: 'done'; requestId: string; result: ChatResult }
  | { type: 'error'; requestId: string; message: string; code?: string }

export interface AnalysisMeta {  providerId?: string
  providerName?: string
  model?: string
  durationMs: number
  tokens?: { input: number; output: number; total: number }
  attempts: number
}

/** 一次分析的完整结果，用于历史与展示 */
export interface AnalysisRecord {
  id: string
  createdAt: string
  input: RequirementInput
  status: 'ok' | 'insufficient'
  analysis?: RequirementAnalysis
  missing?: MissingInfo[]
  reason?: string
  issues: ValidationIssue[]
  markdown: string
  meta: AnalysisMeta
  /** 多轮对话记录 */
  messages?: ChatMessage[]
  /** 分析配图 */
  diagrams?: DiagramSpec[]
  /** 页面说明型原型（分析完成后按需生成） */
  prototype?: PrototypeSpec
  /** HTML 原型文件，可用默认浏览器打开 */
  prototypeHtml?: PrototypeHtmlFile
  /** 分析时从项目代码里读到的真实表结构 */
  scan_tables?: ScanTable[]
}

/** 模型一次返回的包裹结构 */
export type ModelResponse =
  | { status: 'ok'; analysis: RequirementAnalysis; diagrams?: DiagramSpec[] }
  | { status: 'insufficient'; missing: MissingInfo[]; reason: string }

/** 流式事件 */
export type AnalysisStreamEvent =
  | { type: 'start'; requestId: string }
  | { type: 'stage'; requestId: string; stage: string }
  | { type: 'delta'; requestId: string; text: string }
  | { type: 'done'; requestId: string; record: AnalysisRecord }
  | { type: 'error'; requestId: string; message: string; code?: string }

export const DEPTH_LABELS: Record<Depth, string> = {
  brief: '简报',
  standard: '标准',
  full: '完整'
}

export const PROJECT_ROLE_LABEL: Record<ProjectRole, string> = {
  frontend: '前端项目',
  backend: '后端项目',
  fullstack: '全栈项目',
  auto: '未指定端'
}

export const DEPTH_DESCRIPTIONS: Record<Depth, string> = {
  brief: '只做需求定性与歧义暴露，不展开产品需求与任务拆解',
  standard: '定性 + 产品需求 + 验收标准 + 任务拆解',
  full: '在标准基础上增加技术方案要点与全量风险'
}
