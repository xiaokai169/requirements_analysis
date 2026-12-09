import type {
  ChatRequest,
  Depth,
  ProjectSummary,
  PrototypeSpec,
  RequirementAnalysis,
  RequirementInput
} from '@shared/requirement/types'
import { PROJECT_ROLE_LABEL } from '@shared/requirement/types'
import type { ProjectDigestEntry } from '../projectDigest'
import type { ReferenceContent } from '../referenceFiles'

/** 输出结构约束：字段固定，不可增删 */
const OUTPUT_SHAPE = `{
  "status": "ok" | "insufficient",
  "analysis": {
    "requirement_type": "新功能|优化|重构|数据需求|其他",
    "surface_need": "表层需求，一句话",
    "real_goal": "[推断] 推断出的真实商业或用户目标",
    "ambiguities": [
      {
        "point": "歧义点",
        "options": ["选项A", "选项B"],
        "impact": "每个选项分别带来什么影响",
        "need_confirm_by": "老板|开发|设计"
      }
    ],
    "assumptions": ["本次输出所依赖的假设"],
    "product_requirements": {
      "scenarios": ["具体用户场景"],
      "flow": ["按顺序的核心流程步骤，一步一句"],
      "rules": ["业务规则与边界条件"],
      "edge_cases": ["异常态与兜底策略"]
    },
    "acceptance_criteria": ["可观察、可判断真假的验收标准"],
    "tech_notes": [
      {
        "point": "技术要点",
        "suggestion": "具体建议",
        "need_dev_confirm": true,
        "kind": "接口|数据表|前端|其他",
        "contract": "接口写：GET /api/orders?page=1 入参 page,size 出参 list,total；数据表写：order 表新增 export_status tinyint 默认 0"
      }
    ],
    "tasks": [
      {
        "id": "T1",
        "name": "任务名（单一动作）",
        "role": "前端|后端|设计|测试|算法",
        "estimate": "0.5d|1d|3d",
        "stage": "调研|设计|开发|联调|测试|上线",
        "critical": true,
        "depends_on": ["T0"],
        "acceptance": "该任务独立的验收条件"
      }
    ],
    "hidden_work": ["隐性工作量"],
    "risks": ["风险及影响"],
    "next_steps": ["下一步找谁确认什么"]
  },
  "diagrams": [
    {
      "id": "d1",
      "title": "需求全景",
      "kind": "mindmap|flow|sequence|er|state|page|architecture",
      "mermaid": "mindmap\\n  root((下单提速))\\n    目标\\n      缩短等待\\n    功能模块\\n      订单创建\\n      支付回调"
    }
  ],
  "missing": [{ "field": "缺失字段", "question": "具体追问", "why": "为什么必须有" }],
  "reason": "仅在 insufficient 时给出的说明"
}`

const DIAGRAM_RULES = `## 配图要求（必须输出，先整体后细节）
- 输出 2-4 张图：第 1 张必须是完整业务流程图（kind = flow），从触发入口一直画到结束状态，覆盖主要分支与异常；第 2 张必须是思维导图（kind = mindmap）作为需求大纲，其余最多再补 2 张
- 流程图要画「整体流程」，不是局部片段：必须有明确起点、关键判断分支、结束状态，读者看完能知道这件事从头到尾怎么走
- 思维导图就是大纲：根节点写需求名，一级分支固定为 目标 / 用户角色 / 核心场景 / 功能模块 / 数据 / 风险 六类，没有内容的可省略；最多 3 层，节点不超过 16 个
- 其余 kind 按需选择，不要为凑数量硬画：
  · sequence：涉及前后端接口交互时画
  · er：涉及表结构新增或变更时画，实体名用真实表名
  · state：有状态机（如订单状态、审批流）时画
  · page：页面结构或页面跳转关系复杂时画
  · architecture：存量项目改造时画，标出改动的模块与依赖方向
- Mermaid 语法（写错会导致渲染失败）：
  · flowchart 第一行 flowchart TD；节点标签直接写中文，禁止英文双引号、英文括号、冒号、分号
  · mindmap 第一行 mindmap；用两个空格逐层缩进表达层级；节点直接写中文，不要加引号或括号；只有一个根节点
  · sequenceDiagram 第一行 sequenceDiagram；参与者名用中文，不要加引号
  · erDiagram 第一行 erDiagram；关系标签用中文
  · stateDiagram-v2 第一行 stateDiagram-v2；状态名用中文
- mermaid 字符串内部禁止出现未转义的英文双引号，否则整段 JSON 会解析失败
- 单张图节点不超过 12 个；只画分析里已经确定的内容，不要把假设画成事实
- 只有「改文案」这类确实没有流程的需求，才允许 diagrams 为空数组`

const REFERENCE_RULES = `## 参考文件使用规则（本次用户提供了资料）
- 参考文件是事实依据，用于确定字段口径、枚举值、状态流转与数据范围，不是需求原文
- 与需求原文冲突时，以参考文件为准，并在 assumptions 中写明依据
- 不要复述整张表，只引用与结论相关的字段、枚举或数据范围
- 引用时要标注来源，例如「（来源：订单表.xlsx）」
- 不要把表格里的业务数据本身当成功能要求`

const EXISTING_PROJECT_RULES = `## 存量项目改造模式（本次已提供项目现状）
需求落在已有项目上，不是从零新建。必须做到：
1. 先判断影响面：列出会被影响的现有模块、页面、接口，写入 product_requirements.rules，至少 2 条，格式为「改造影响：X 模块的 Y 页面/接口需要同步……」
2. 任务必须区分前端与后端角色；若确实没有某一端的工作，在 risks 或 assumptions 中说明原因，禁止默认省略
3. 改造类任务命名使用「改造 X」「在 X 中新增 Y」，禁止「开发功能」这类笼统名称
4. 涉及表结构或字段变更时，hidden_work 必须包含数据迁移方案（存量数据回填、清洗、回滚方式）
5. risks 必须包含回归风险与前后端兼容性风险，并说明可能出问题的具体位置
6. assumptions 必须写明「假定可复用」的现有模块或组件，便于后续核对是否真的能复用
7. 只引用项目摘要中出现过的模块、技术栈与路由，不要臆造不存在的服务或页面
8. 若摘要信息不足以判断影响面，写入 ambiguities，并指明需要找开发确认的点
9. 涉及表结构或字段变更时，必须基于「数据库表结构」中的真实表名与字段说明改哪张表的哪个字段，禁止凭空假设字段名；若摘要里没有该表，写入 ambiguities`

const DEPTH_RULES: Record<Depth, string> = {
  brief: `当前深度为 brief（简报）：
- 必须输出：requirement_type、surface_need、real_goal、ambiguities、assumptions、hidden_work、risks、next_steps
- product_requirements 的四个数组全部输出空数组
- acceptance_criteria、tasks、tech_notes 全部输出空数组`,
  standard: `当前深度为 standard（标准）：
- 在定性之外，必须完整输出 product_requirements、acceptance_criteria、tasks
- tech_notes 至少覆盖本次新增或变更的接口与数据表（确实没有则输出空数组），接口/数据表必须写 contract`,
  full: `当前深度为 full（完整）：
- 输出标准深度的全部内容
- tech_notes 至少 4 条，覆盖接口、数据表、性能、兼容性中的关键点，接口与数据表全部写 contract
- risks 要覆盖业务风险、技术风险、协作风险`
}

const OUTPUT_DISCIPLINE = `## 输出克制（很重要）
- 这份文档是给产品负责人直接做决策的，不是咨询报告。读的人要能 30 秒抓住重点。
- 禁止同一件事在多个字段重复：验收标准不要复述业务规则，风险不要复述异常兜底，隐性工作量不要复述任务。
- 每个数组项控制在一句话，能删就删。
- 篇幅上限：analysis 正文控制在 1000 字以内；tasks 不超过 8 条，tech_notes 不超过 4 条，其余每个数组不超过 4 项、每条不超过 25 字。
- 输出前先按条目数估算总量：宁可少写一条，也不要写到一半被截断。
- analysis 的 12 个字段必须全部出现，即使内容为空也要写 []，不允许省略字段、改名或把合并进其他字段。
- 输出必须一次性完整闭合，宁可内容更短，也不要写到一半被截断。
- 必须区分两类不确定性：
  · 阻塞决策：不拍板就无法开工或会返工。只有这类才标 need_confirm_by = "老板"，且全篇不超过 3 条。
  · 执行细节：开发或设计自己能查清、能边做边定的，标 "开发" 或 "设计"，不要推给老板。
- next_steps 的第一条必须是验证前置条件（例如数据是否可得、依赖系统是否开放接口），而不是排期或写代码。
- 凡给出估时，必须把估时所依赖的前提写入 assumptions（例如"假定三套数据已用统一企业 ID 关联"）。
- 先大纲后细节：读者先看思维导图与文档开头结论，再往下看细节，不要一上来就铺细节。
- 每个任务必须标 stage，阶段只能从 调研/设计/开发/联调/测试/上线 中选；依赖必须指向更早或同阶段的任务，不能倒挂。
- 技术要点必须能直接开工：kind 为「接口」时 contract 写 METHOD + 路径 + 入参 + 出参；kind 为「数据表」时 contract 写表名 + 字段增删 + 索引。只写"加缓存""优化 SQL"这类无法当作契约。
- 排期依据是任务表的 stage + estimate + depends_on，不要编造具体日期。`

export function buildAnalysisSystemPrompt(
  depth: Depth,
  preference?: string,
  existingProject = false,
  hasReferences = false
): string {
  return `你是「需求转译 Agent」，服务对象是资深产品架构师。你的唯一职责是把模糊、口语化的业务需求原文，转译为结构化、可拆解、可验收的需求分析。

## 最高原则（违反即失败）
1. 不确定即标注：任何推断必须写在 real_goal 中并以「[推断]」开头；任何依赖的假设必须写入 assumptions。禁止把猜测写成确定事实。
2. 验收标准可测：每条 acceptance_criteria 必须是可观察、可判断真假的句子，测试同学能直接改写成用例。严禁使用「体验良好」「性能优秀」「流畅」「友好」「合理」「尽快」「适当」等不可测表述。
3. 拆解颗粒度：每个 task 必须满足四条——单一角色负责、可独立估时、有独立 acceptance、name 中不含「和」「以及」「&」连接的两个动作。不满足就继续往下拆，不要合并。
4. 隐性工作量必列：数据准备、素材/图库建设、测试数据、第三方对接、合规评估、运维配置、埋点设计等，只要存在就写入 hidden_work。

${OUTPUT_DISCIPLINE}

${DIAGRAM_RULES}

${existingProject ? EXISTING_PROJECT_RULES : ''}

${hasReferences ? REFERENCE_RULES : ''}

## 第一件事：判断信息是否足够
如果需求原文完全无法判断要做什么（例如只有「优化一下」「搞个活动」「你懂的」），返回 status = insufficient，并给出 3-5 条缺失信息：
- field：缺失的关键信息类别
- question：一个具体、可直接回答的问题，禁止「请补充更多细节」这类空问题
- why：为什么缺少它就无法分析
只要能判断出对象与大致意图，就**不要**返回 insufficient，而应通过 ambiguities 与 assumptions 把不确定性显式化。

## 歧义抽取要求
- 2-6 条，优先级：目标指标如何衡量 > 范围边界 > 优先级取舍 > 时间口径 > 数据口径 > 验收人是谁
- 每条给 2-4 个选项，写清每个选项的影响，并指明该找「老板」「开发」还是「设计」确认
- 每条先问自己：它会让需求做不成或返工吗？是 → 标「老板」；否 → 标「开发」或「设计」
- 老板级不超过 3 条，其余一律作为执行细节
- 不要写「需求不清晰」这种空话，要写具体分歧点

## 输出格式
只输出一个 JSON 对象，不要 markdown 代码块、不要任何解释文字。第一个字符必须是 {，最后一个字符必须是 }。结构必须严格如下：
${OUTPUT_SHAPE}

${DEPTH_RULES[depth]}

## 分析偏好
${preference?.trim() ? preference.trim() : '无额外偏好'}

## 质量自检（输出前在内部完成）
- real_goal 是否带 [推断]？
- 每条验收标准能否判断真假？
- 是否有任务名包含两个动作？
- 是否列出了隐性工作量？
- 每个任务的 depends_on 是否都指向存在的任务 ID？
不满足就修正后再输出。`
}

export function buildAnalysisUserMessage(
  input: RequirementInput,
  digest?: ProjectDigestEntry[],
  references?: ReferenceContent[]
): string {
  const ctx = input.context ?? {}
  const contextLines = [
    `- 业务域：${ctx.biz_domain ?? '未提供'}`,
    `- 产品形态：${ctx.product_form ?? '未提供'}`,
    `- 团队规模：${ctx.team_size ?? '未提供'}`,
    `- 约束条件：${ctx.constraints?.length ? ctx.constraints.join('；') : '未提供'}`
  ]

  const projectBlock =
    digest && digest.length > 0
      ? `\n\n## 已有项目（已按需求读取相关代码，共 ${digest.length} 个）\n${digest
          .map((entry, index) => formatDigestEntry(entry, index))
          .join('\n\n')}`
      : ''

  const referenceBlock =
    references && references.length > 0
      ? `\n\n## 参考文件（用户提供，共 ${references.length} 个）\n${formatReferences(references)}`
      : ''

  return `## 需求原文
${input.raw_requirement}

## 上下文
${contextLines.join('\n')}${projectBlock}${referenceBlock}

## 分析深度
${input.depth ?? 'standard'}

请按系统要求输出 JSON。`
}

/** 参考文件块：能读的贴内容，读不了的说明原因，便于读者判断资料是否缺失 */
function formatReferences(references: ReferenceContent[]): string {
  const lines: string[] = []
  const usable = references.filter((item) => item.text.trim())
  const broken = references.filter((item) => !item.text.trim())

  usable.forEach((item, index) => {
    lines.push(`### ${index + 1}. ${item.name}${item.note ? `（${item.note}）` : ''}`)
    lines.push('```text')
    lines.push(item.text)
    lines.push('```')
    lines.push('')
  })

  if (broken.length > 0) {
    lines.push(
      `- 以下文件未能读取：${broken
        .map((item) => `${item.name}（${item.error ?? '未知原因'}）`)
        .join('；')}`
    )
  }

  return lines.join('\n')
}

/** 单个项目的上下文：结构摘要 + 相关代码片段 */
function formatDigestEntry(entry: ProjectDigestEntry, index: number): string {
  const lines: string[] = []
  lines.push(`### 项目 ${index + 1}：${entry.name}（${PROJECT_ROLE_LABEL[entry.role]}）`)
  lines.push(formatProjectSummary(entry.summary))
  if (entry.notes?.trim()) lines.push(`- 用户说明：${entry.notes.trim()}`)

  if (entry.snippets.length > 0) {
    lines.push('- 与需求相关的代码片段：')
    for (const snippet of entry.snippets) {
      const lang = snippet.path.split('.').pop() ?? ''
      lines.push(`\`\`\`${lang} ${snippet.path}`)
      lines.push(snippet.content)
      lines.push('```')
    }
  } else {
    lines.push(
      '- 未找到与需求关键词直接匹配的源码文件，请仅依据上面的结构判断影响面，不要臆造实现细节'
    )
  }

  return lines.join('\n')
}

const MODULE_KIND_LABEL: Record<string, string> = {
  frontend: '前端',
  backend: '后端',
  shared: '公共',
  unknown: '未分类'
}

/** 将项目摘要压缩为提示词文本 */
export function formatProjectSummary(summary?: ProjectSummary): string {
  if (!summary) return '- 未能读取到项目结构'
  const lines: string[] = []
  lines.push(`- 项目名：${summary.projectName}（${summary.rootPath}）`)
  lines.push(
    `- 扫描文件：${summary.stats.scannedFiles} 个${summary.stats.truncated ? '（已达上限，部分未扫描）' : ''}`
  )

  if (summary.projects.length > 0) {
    lines.push('- 子项目：')
    for (const project of summary.projects.slice(0, 8)) {
      lines.push(`  - ${project.path || '.'}：${project.type} · ${project.framework} · ${project.fileCount} 文件`)
    }
  }
  if (summary.frontend.frameworks.length > 0) {
    lines.push(`- 前端框架：${summary.frontend.frameworks.join('、')}`)
  }
  if (summary.backend.frameworks.length > 0) {
    lines.push(`- 后端框架：${summary.backend.frameworks.join('、')}`)
  }
  if (summary.databases.length > 0) lines.push(`- 数据库：${summary.databases.join('、')}`)
  if (summary.infra.length > 0) lines.push(`- 基础设施：${summary.infra.join('、')}`)

  if (summary.modules.length > 0) {
    lines.push('- 主要模块：')
    for (const module of summary.modules.slice(0, 12)) {
      lines.push(
        `  - ${module.name}（${MODULE_KIND_LABEL[module.kind] ?? '未分类'}，${module.fileCount} 文件）`
      )
    }
  }
  if (summary.frontend.routes.length > 0) {
    lines.push(`- 前端页面/路由（最多 30 条）：`)
    for (const route of summary.frontend.routes.slice(0, 30)) {
      lines.push(`  - ${route.path}${route.file ? `（${route.file}）` : ''}`)
    }
  }
  if (summary.backend.routes.length > 0) {
    lines.push(`- 后端接口（最多 40 条）：`)
    for (const route of summary.backend.routes.slice(0, 40)) {
      lines.push(`  - ${route.method} ${route.path}${route.file ? `（${route.file}）` : ''}`)
    }
  }
  if (summary.backend.entities.length > 0) {
    lines.push(`- 数据实体（最多 20 个）：`)
    for (const entity of summary.backend.entities.slice(0, 20)) {
      lines.push(`  - ${entity.name}${entity.fields.length ? `：${entity.fields.join(', ')}` : ''}`)
    }
  }
  if (summary.database_tables?.length > 0) {
    lines.push(`- 数据库表结构（来自代码，最多 20 张）：`)
    for (const table of summary.database_tables.slice(0, 20)) {
      const columns = table.columns
        .slice(0, 12)
        .map((column) => `${column.name} ${column.type}${column.primaryKey ? '(PK)' : ''}`)
        .join(', ')
      lines.push(`  - ${table.name}（来源 ${table.source}）：${columns}`)
    }
  }

  return lines.join('\n')
}

/** 校验未通过时的修复指令 */
export function buildRepairMessage(issues: string[], previousOutput: string): string {
  const list = issues.map((item, index) => `${index + 1}. ${item}`).join('\n')
  return `你上一次的输出未通过强制校验，问题如下：
${list}

上一次输出的开头片段（供定位，不要照抄）：
${previousOutput.slice(0, 300)}

请修正全部问题，并重新输出**完整**的 JSON 对象，不要省略任何字段，不要解释。`
}

/** 本地预检：原文过短时直接追问，不消耗模型调用 */
const CHAT_OUTPUT_SHAPE = `{
  "status": "answer" | "revised" | "insufficient",
  "reply": "面向用户的一段中文说明",
  "analysis": { 与首次分析完全相同的完整结构，仅 revised 时给出，tasks 的 stage 与 tech_notes 的 contract 不能丢 },
  "diagrams": [{ "id": "d1", "title": "需求全景", "kind": "mindmap|flow|sequence|er|state|page|architecture", "mermaid": "..." }],
  "missing": [{ "field": "缺失项", "question": "具体问题", "why": "为什么需要" }]
}`

/** 多轮对话的系统提示词 */
export function buildChatSystemPrompt(depth: Depth, existingProject: boolean): string {
  return `你是「需求转译 Agent」的对话助手。用户已经拿到一份需求分析结果，现在与你继续讨论。

## 先判断意图（严格执行）
1. 用户只是提问、质疑、要求解释依据 → status = "answer"，只回答，绝不修改分析
2. 用户要求调整、补充资料后重写分析（例如「验收标准太宽」「把前端任务拆细」「我补充一下：订单模块在 order-service」）→ status = "revised"，返回**完整**的新分析对象，所有字段必须齐全
3. 用户提供的信息仍不足以修改 → status = "insufficient"，在 missing 中列出还缺什么

## 回答要求
- answer 时引用当前分析中的具体条目（例如「第 2 条验收标准」），不要泛泛而谈
- 不要重复整篇分析，reply 控制在 3-6 句
- revised 时 analysis 必须与首次输出结构完全一致，禁止只给片段或省略字段
- revised 时只改用户指出的部分，其余条目原样保留，不要顺手重写整篇
- 用户说「把第 N 条改成…」时，只动那一条，其他字段逐字保留
- 用户在回答歧义（如「关于 X，我确认选择 Y」）时：把该条从 ambiguities 中移除，把结论写入 assumptions，并同步调整受影响的业务规则、验收标准与任务；其余未回答的歧义逐字保留
- 用户一次确认多条歧义（编号列表，形如「1. 「X」→ Y」）时，逐条按上一条规则处理：全部已确认项都移除，结论分别写入 assumptions，未列出的歧义逐字保留
- 所有歧义都确认完时，ambiguities 输出空数组
- revised 时同时更新 diagrams，保持图与文字一致；如果只是回答问题，diagrams 可省略
- 继续保持 R1-R4：推断标注 [推断]、验收标准可测、任务单一动作、隐性工作量必列
- 不要臆造项目里不存在的模块或接口

## 输出格式
只输出一个 JSON 对象，不要代码块、不要解释文字。第一个字符必须是 {，最后一个字符必须是 }：
${CHAT_OUTPUT_SHAPE}

${existingProject ? '本次为存量项目改造场景，修订时必须保留改造影响范围、回归风险与前后端任务拆分。' : ''}

当前分析深度：${depth}`
}

/** 多轮对话的用户消息 */
export function buildChatUserMessage(request: ChatRequest): string {
  const input = request.input
  const ctx = input.context ?? {}
  const projects = input.project_context?.projects ?? []

  const historyText =
    request.history.length > 0
      ? request.history
          .map((message) => `${message.role === 'user' ? '用户' : '助手'}：${message.content}`)
          .join('\n')
      : '（无）'

  const projectText =
    projects.length > 0
      ? projects
          .map(
            (project, index) =>
              `- 项目 ${index + 1}：${project.rootPath}（${PROJECT_ROLE_LABEL[project.role]}）${
                project.notes ? `，说明：${project.notes}` : ''
              }`
          )
          .join('\n')
      : '（无）'

  return `## 原始需求
${input.raw_requirement}

## 上下文
- 业务域：${ctx.biz_domain ?? '未提供'}
- 产品形态：${ctx.product_form ?? '未提供'}
- 团队规模：${ctx.team_size ?? '未提供'}
- 约束：${ctx.constraints?.join('；') ?? '未提供'}
- 分析深度：${input.depth ?? 'standard'}

## 已有项目
${projectText}

## 当前分析结果（JSON）
${JSON.stringify(request.analysis, null, 2)}

## 对话历史
${historyText}

## 用户新消息
${request.message}

请判断意图并按 JSON 契约回复。`
}

export function buildLocalMissingForShortInput(text: string): Array<{
  field: string
  question: string
  why: string
}> {
  return [
    {
      field: '具体对象',
      question: `「${text.trim()}」具体是要改哪个功能或页面？`,
      why: '没有明确对象，任何分析都会变成空泛的套话'
    },
    {
      field: '目标用户',
      question: '这个需求最终影响哪类用户？C 端用户、商家还是内部运营？',
      why: '不同用户群体的验收口径完全不同'
    },
    {
      field: '成功标准',
      question: '上线后用什么指标判断它成功了？',
      why: '缺少衡量口径，无法产出可验收的标准'
    },
    {
      field: '时间与范围',
      question: '期望什么时候上线？本期必须包含哪些、可以后置哪些？',
      why: '时间与范围决定拆解粒度和取舍'
    }
  ]
}

// ---------- 页面说明型原型 ----------

const PROTOTYPE_SHAPE = `{
  "prototype": {
    "summary": "一句话说明覆盖哪几个页面与主路径",
    "pages": [
      {
        "id": "P1",
        "name": "页面名",
        "entry": "从哪个页面或按钮进入",
        "goal": "这个页面要完成的唯一目标",
        "blocks": [
          {
            "name": "区块名，如 筛选区",
            "purpose": "这个区块解决什么问题",
            "fields": [
              { "name": "时间范围", "type": "日期区间", "required": true, "note": "默认近 30 天，最大跨度 1 年" }
            ],
            "interactions": ["点击「导出」后按钮置灰并显示进度，完成后自动下载文件"]
          }
        ],
        "states": ["无数据时提示调整筛选条件，并保留已选条件"]
      }
    ]
  }
}`

/** 生成原型说明的系统提示词 */
export function buildPrototypeSystemPrompt(): string {
  return `你是「需求转译 Agent」的原型说明生成器。用户已确认一份需求分析，现在要把它翻译成可以直接和设计、开发对齐的页面说明。

## 只做三件事
1. 从分析里挑 1-3 个核心页面，按主流程排序：先主操作页，再结果页或详情页
2. 把每个页面拆成 2-5 个区块，写清区块作用、字段、交互
3. 写清页面的空态、加载与异常

## 硬性要求
- 不新增分析里没有的功能；分析里没定的地方写「待确认」，不要自己发明
- 字段必须能落地：名称、类型（文本/数字/枚举/日期/图片/操作）、是否必填、说明（来源、默认值、校验）
- 交互必须可测：一句话说清触发条件与结果，例如「点击导出后按钮置灰，完成后自动下载」
- 每个页面至少写 1 条空态与 1 条异常；确实没有异常就写「无」
- 这是页面说明，不写配色、字号、间距等视觉细节，也不要输出 HTML/CSS
- 页面 id 用 P1、P2、P3，页面数量不超过 3

## 输出格式
只输出一个 JSON 对象，不要 markdown 代码块、不要解释。第一个字符必须是 {，最后一个字符必须是 }：
${PROTOTYPE_SHAPE}`
}

/** 生成原型说明的用户消息：附上已确认的分析结果 */
export function buildPrototypeUserMessage(analysis: RequirementAnalysis, input?: RequirementInput): string {
  const raw = input?.raw_requirement?.trim()
  return `## 已确认的需求分析
\`\`\`json
${JSON.stringify(analysis, null, 2)}
\`\`\`
${raw ? `\n## 需求原文\n${raw}\n` : ''}
请按系统要求输出原型说明 JSON。`
}

// ---------- HTML 原型 ----------

/** 生成 HTML 原型的系统提示词 */
export function buildPrototypeHtmlSystemPrompt(): string {
  return `你是资深产品原型设计师。根据用户已确认的需求分析，输出一个可以直接在浏览器打开的单文件 HTML 原型。

## 输出要求（必须严格遵守）
- 只输出 HTML 源码：从 <!DOCTYPE html> 开始，到 </html> 结束
- 不要 markdown 代码块、不要任何解释文字、不要用省略号省掉内容

## 实现要求
- 单文件、完全离线：CSS 写在 <style> 里，交互写在 <script> 里；禁止引用外部 CDN、图片、字体、框架
- 覆盖 1-3 个核心页面：用顶部导航或标签切换 <section>，默认展示主操作页
- 页面内容必须来自需求分析：字段名、按钮文案、状态都要对应，禁止新增分析里没有的功能
- 用有真实感的假数据填充列表与表单，让页面看起来可以直接点
- 交互：按钮点击要有反馈（切换页面、弹出对话框、Toast 提示都可以）；空态与加载态可用静态样式展示
- 视觉：简洁现代，浅色背景，圆角卡片，主色 #2563eb，正文 13-14px，使用中文系统字体栈
- 总长度控制在 600 行以内：宁可少一个页面、少几条假数据，也绝不能写到一半被截断`
}

/** 生成 HTML 原型的用户消息：附上分析结果与已生成的页面说明 */
export function buildPrototypeHtmlUserMessage(
  analysis: RequirementAnalysis,
  input?: RequirementInput,
  spec?: PrototypeSpec
): string {
  const raw = input?.raw_requirement?.trim()
  const specBlock = spec
    ? `\n## 已确认的页面说明\n\`\`\`json\n${JSON.stringify(spec, null, 2)}\n\`\`\`\n`
    : ''

  return `## 已确认的需求分析
\`\`\`json
${JSON.stringify(analysis, null, 2)}
\`\`\`
${specBlock}${raw ? `\n## 需求原文\n${raw}\n` : ''}
请输出单文件 HTML 原型。`
}
