import { existsSync } from 'node:fs'
import { readFile, readdir, stat } from 'node:fs/promises'
import { basename, extname, join, relative, sep } from 'node:path'
import type {
  ProjectSummary,
  ScanColumn,
  ScanEntity,
  ScanModule,
  ScanProject,
  ScanRoute,
  ScanTable
} from '@shared/requirement/types'

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  'vendor',
  'target',
  '.idea',
  '.vscode',
  'assets',
  '.cache'
])

const MANIFEST_FILES = new Set([
  'package.json',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'go.mod',
  'requirements.txt',
  'pyproject.toml',
  'Cargo.toml',
  'composer.json',
  'docker-compose.yml',
  'docker-compose.yaml',
  'Dockerfile'
])

const SOURCE_EXT = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.vue',
  '.java',
  '.kt',
  '.py',
  '.go',
  '.cs',
  '.php',
  '.rb'
])

const MAX_FILES = 2500
const MAX_DEPTH = 7
const MAX_READ_BYTES = 256 * 1024
const MAX_ROUTE_FILES = 400

export interface ScanProgress {
  scanned: number
  phase: string
}

interface Collected {
  files: string[]
  manifests: Map<string, string>
  rootDirNames: string[]
  skippedDirs: number
  truncated: boolean
  totalFiles: number
}

async function collect(root: string, onProgress?: (p: ScanProgress) => void): Promise<Collected> {
  const collected: Collected = {
    files: [],
    manifests: new Map(),
    rootDirNames: [],
    skippedDirs: 0,
    truncated: false,
    totalFiles: 0
  }

  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH) return
    if (collected.files.length >= MAX_FILES) {
      collected.truncated = true
      return
    }

    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const full = join(dir, entry.name)

      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) {
          collected.skippedDirs += 1
          continue
        }
        if (depth === 0) collected.rootDirNames.push(entry.name)
        await walk(full, depth + 1)
        continue
      }

      if (!entry.isFile()) continue
      collected.totalFiles += 1

      const rel = relative(root, full).split(sep).join('/')
      collected.files.push(rel)

      if (MANIFEST_FILES.has(entry.name) && collected.manifests.size < 40) {
        try {
          const info = await stat(full)
          if (info.size <= MAX_READ_BYTES) {
            collected.manifests.set(rel, await readFile(full, 'utf-8'))
          }
        } catch {
          /* 忽略读取失败 */
        }
      }

      if (collected.files.length % 200 === 0) {
        onProgress?.({ scanned: collected.files.length, phase: '遍历目录' })
        // 让出事件循环，避免阻塞窗口
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }
  }

  await walk(root, 0)
  return collected
}

function joinFrameworks(current: string[], found: string[]): string[] {
  return Array.from(new Set([...current, ...found]))
}

/** 根据清单文件识别项目类型与框架 */
function detectProjects(collected: Collected): {
  projects: ScanProject[]
  frontendFrameworks: string[]
  backendFrameworks: string[]
  databases: string[]
  infra: string[]
} {
  const projects: ScanProject[] = []
  let frontendFrameworks: string[] = []
  let backendFrameworks: string[] = []
  const databases: string[] = []
  const infra: string[] = []

  const depsText = (content: string) => content.toLowerCase()

  for (const [path, content] of collected.manifests) {
    const lower = depsText(content)
    const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '.'

    if (path.endsWith('package.json')) {
      const frontend: string[] = []
      const backend: string[] = []
      if (lower.includes('"next"')) frontend.push('Next.js')
      if (lower.includes('"react"')) frontend.push('React')
      if (lower.includes('"vue"')) frontend.push('Vue')
      if (lower.includes('"@angular/core"')) frontend.push('Angular')
      if (lower.includes('"svelte"')) frontend.push('Svelte')
      if (lower.includes('"@nestjs/core"')) backend.push('NestJS')
      if (lower.includes('"express"')) backend.push('Express')
      if (lower.includes('"koa"')) backend.push('Koa')
      if (lower.includes('"fastify"')) backend.push('Fastify')

      frontendFrameworks = joinFrameworks(frontendFrameworks, frontend)
      backendFrameworks = joinFrameworks(backendFrameworks, backend)

      projects.push({
        path: dir,
        type: frontend.length && backend.length ? '全栈' : frontend.length ? '前端' : backend.length ? '后端' : '其他',
        framework: [...frontend, ...backend].join(' + ') || 'Node.js',
        fileCount: collected.files.filter((f) => f.startsWith(dir === '.' ? '' : `${dir}/`)).length
      })

      if (lower.includes('"mysql"') || lower.includes('"mysql2"') || lower.includes('"mariadb"')) databases.push('MySQL')
      if (lower.includes('"pg"') || lower.includes('"postgres"')) databases.push('PostgreSQL')
      if (lower.includes('"mongodb"') || lower.includes('"mongoose"')) databases.push('MongoDB')
      if (lower.includes('"sqlite3"') || lower.includes('"better-sqlite3"')) databases.push('SQLite')
      if (lower.includes('"prisma"')) infra.push('Prisma')
      if (lower.includes('"redis"') || lower.includes('"ioredis"')) infra.push('Redis')
      if (lower.includes('"kafka"')) infra.push('Kafka')
      if (lower.includes('"amqplib"') || lower.includes('"rabbitmq"')) infra.push('RabbitMQ')
    }

    if (path.endsWith('pom.xml') || path.endsWith('build.gradle') || path.endsWith('build.gradle.kts')) {
      const framework = lower.includes('spring-boot') ? 'Spring Boot' : 'Java'
      backendFrameworks = joinFrameworks(backendFrameworks, [framework])
      projects.push({ path: dir, type: '后端', framework, fileCount: countUnder(collected.files, dir) })
      if (lower.includes('mysql')) databases.push('MySQL')
      if (lower.includes('postgres')) databases.push('PostgreSQL')
      if (lower.includes('redis')) infra.push('Redis')
      if (lower.includes('elasticsearch')) infra.push('Elasticsearch')
    }

    if (path.endsWith('go.mod')) {
      const framework = lower.includes('gin-gonic') ? 'Gin' : lower.includes('fiber') ? 'Fiber' : 'Go'
      backendFrameworks = joinFrameworks(backendFrameworks, [framework])
      projects.push({ path: dir, type: '后端', framework, fileCount: countUnder(collected.files, dir) })
    }

    if (path.endsWith('requirements.txt') || path.endsWith('pyproject.toml')) {
      const framework = lower.includes('django')
        ? 'Django'
        : lower.includes('fastapi')
          ? 'FastAPI'
          : lower.includes('flask')
            ? 'Flask'
            : 'Python'
      backendFrameworks = joinFrameworks(backendFrameworks, [framework])
      projects.push({ path: dir, type: '后端', framework, fileCount: countUnder(collected.files, dir) })
      if (lower.includes('psycopg') || lower.includes('postgres')) databases.push('PostgreSQL')
      if (lower.includes('pymysql') || lower.includes('mysqlclient')) databases.push('MySQL')
      if (lower.includes('sqlalchemy')) infra.push('SQLAlchemy')
    }

    if (path.endsWith('Cargo.toml')) {
      projects.push({ path: dir, type: '后端', framework: 'Rust', fileCount: countUnder(collected.files, dir) })
    }

    if (path.endsWith('docker-compose.yml') || path.endsWith('docker-compose.yaml')) {
      const services: string[] = []
      const serviceRe = /^\s{2}([a-zA-Z0-9_-]+):\s*$/gm
      let match
      while ((match = serviceRe.exec(content)) !== null) {
        services.push(match[1])
      }
      if (services.length) infra.push(`Docker Compose(${services.slice(0, 6).join(', ')})`)
      else infra.push('Docker Compose')
    }

    if (path.endsWith('Dockerfile')) {
      infra.push('Docker')
    }
  }

  return {
    projects,
    frontendFrameworks,
    backendFrameworks,
    databases: Array.from(new Set(databases)),
    infra: Array.from(new Set(infra))
  }
}

function countUnder(files: string[], dir: string): number {
  const prefix = dir === '.' ? '' : `${dir}/`
  return files.filter((file) => file.startsWith(prefix)).length
}

const FRONTEND_ROUTE_PATTERNS: RegExp[] = [
  /path\s*:\s*['"`]([^'"`]+)['"`]/g,
  /<Route[^>]*path=["']([^"']+)["']/g
]

const BACKEND_ROUTE_PATTERNS: Array<{ re: RegExp; fixedMethod?: string }> = [
  { re: /@(GetMapping|PostMapping|PutMapping|DeleteMapping)\(\s*(?:value\s*=\s*)?["'`]([^"'`]+)["'`]/g },
  { re: /@(Get|Post|Put|Delete|Patch)\(\s*["'`]([^"'`]+)["'`]/g },
  { re: /(?:app|router)\.(get|post|put|delete|patch)\(\s*["'`]([^"'`]+)["'`]/gi },
  { re: /\.(GET|POST|PUT|DELETE|PATCH)\(\s*["'`]([^"'`]+)["'`]/g }
]

function methodFromToken(token: string): string {
  const upper = token.toUpperCase()
  if (upper.includes('GET')) return 'GET'
  if (upper.includes('POST')) return 'POST'
  if (upper.includes('PUT')) return 'PUT'
  if (upper.includes('DELETE')) return 'DELETE'
  if (upper.includes('PATCH')) return 'PATCH'
  return 'ANY'
}

/** 从源码中提取路由 */
async function extractRoutes(
  root: string,
  files: string[],
  onProgress?: (p: ScanProgress) => void
): Promise<{ frontend: ScanRoute[]; backend: ScanRoute[] }> {
  const frontend: ScanRoute[] = []
  const backend: ScanRoute[] = []

  const candidates = files.filter((file) => SOURCE_EXT.has(extname(file).toLowerCase())).slice(0, MAX_ROUTE_FILES)

  for (let index = 0; index < candidates.length; index += 1) {
    const rel = candidates[index]
    let content = ''
    try {
      const full = join(root, rel)
      const info = await stat(full)
      if (info.size > MAX_READ_BYTES) continue
      content = await readFile(full, 'utf-8')
    } catch {
      continue
    }

    const isFrontend = /\.(tsx|jsx|vue)$/.test(rel) || rel.includes('/pages/') || rel.includes('/views/')
    const isBackend =
      /\.(java|py|go|kt|cs|php|rb)$/.test(rel) || /(controller|route|router|api)/i.test(rel)

    if (isFrontend) {
      for (const pattern of FRONTEND_ROUTE_PATTERNS) {
        pattern.lastIndex = 0
        let match
        while ((match = pattern.exec(content)) !== null && frontend.length < 200) {
          const path = match[1]
          if (!path.startsWith('/')) continue
          frontend.push({ method: 'PAGE', path, file: rel })
        }
      }
      // Next.js 文件路由
      const nextMatch = rel.match(/(?:pages|app)\/(.+)\.(tsx|jsx|ts|js)$/)
      if (nextMatch) {
        frontend.push({ method: 'PAGE', path: `/${nextMatch[1].replace(/\/page$/, '').replace(/\/index$/, '')}`, file: rel })
      }
    }

    if (isBackend) {
      for (const { re } of BACKEND_ROUTE_PATTERNS) {
        re.lastIndex = 0
        let match
        while ((match = re.exec(content)) !== null && backend.length < 300) {
          const token = match[1]
          const path = match[2]
          if (!path) continue
          backend.push({ method: methodFromToken(token), path, file: rel })
        }
      }
    }

    if (index % 60 === 0) {
      onProgress?.({ scanned: index, phase: '提取路由与结构' })
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  return {
    frontend: dedupeRoutes(frontend),
    backend: dedupeRoutes(backend)
  }
}

function dedupeRoutes(routes: ScanRoute[]): ScanRoute[] {
  const seen = new Set<string>()
  const result: ScanRoute[] = []
  for (const route of routes) {
    const key = `${route.method}:${route.path}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push(route)
  }
  return result
}

/** 提取实体模型（类名 + 少量字段） */
async function extractEntities(root: string, files: string[]): Promise<ScanEntity[]> {
  const entities: ScanEntity[] = []
  const candidates = files
    .filter((file) => /\.(java|ts|js|py|prisma)$/.test(file))
    .filter((file) => /(entity|model|schema|domain|pojo|dto)/i.test(file))
    .slice(0, 120)

  for (const rel of candidates) {
    try {
      const content = await readFile(join(root, rel), 'utf-8')
      if (content.length > MAX_READ_BYTES) continue

      const prismaModels = content.matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\}/g)
      for (const match of prismaModels) {
        const fields = match[2]
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line && !line.startsWith('//') && !line.startsWith('@@'))
          .map((line) => line.split(/\s+/)[0])
          .slice(0, 12)
        entities.push({ name: match[1], fields, file: rel })
      }

      const classEntities = content.matchAll(/@Entity[\s\S]{0,200}?class\s+(\w+)/g)
      for (const match of classEntities) {
        const body = content.slice(match.index ?? 0, (match.index ?? 0) + 2000)
        const fields = Array.from(body.matchAll(/private\s+[\w<>\[\]]+\s+(\w+)\s*;/g))
          .map((item) => item[1])
          .slice(0, 12)
        entities.push({ name: match[1], fields, file: rel })
      }

      const baseModels = content.matchAll(/class\s+(\w+)\s*(?:\(\s*\w*Base\w*\s*\)|extends\s+Model)/g)
      for (const match of baseModels) {
        entities.push({ name: match[1], fields: [], file: rel })
      }
    } catch {
      continue
    }
  }

  const seen = new Set<string>()
  return entities
    .filter((entity) => {
      if (seen.has(entity.name)) return false
      seen.add(entity.name)
      return true
    })
    .slice(0, 60)
}

/** 根据一级目录与文件分布推断模块 */
function detectModules(collected: Collected, frontendFrameworks: string[], backendFrameworks: string[]): ScanModule[] {
  const modules: ScanModule[] = []

  for (const name of collected.rootDirNames) {
    const prefix = `${name}/`
    const fileCount = collected.files.filter((file) => file.startsWith(prefix)).length
    if (fileCount === 0) continue

    const lower = name.toLowerCase()
    const kind: ScanModule['kind'] =
      /(web|front|client|ui|app|pages|views|components)/.test(lower) && frontendFrameworks.length
        ? 'frontend'
        : /(server|back|api|service|biz|core|domain)/.test(lower) && backendFrameworks.length
          ? 'backend'
          : /(common|shared|utils|lib|packages)/.test(lower)
            ? 'shared'
            : 'unknown'

    modules.push({ name, path: prefix, fileCount, kind })
  }

  return modules.sort((a, b) => b.fileCount - a.fileCount).slice(0, 20)
}

/** 扫描结果：摘要 + 完整文件清单（供按需读取代码片段使用） */
export interface DetailedScanResult {
  summary: ProjectSummary
  files: string[]
}

/** 扫描项目并返回结构化摘要 */
export async function scanProject(
  root: string,
  onProgress?: (progress: ScanProgress) => void
): Promise<ProjectSummary> {
  const result = await scanProjectDetailed(root, onProgress)
  return result.summary
}

/** 扫描项目，同时返回文件清单 */
export async function scanProjectDetailed(
  root: string,
  onProgress?: (progress: ScanProgress) => void
): Promise<DetailedScanResult> {
  const startedAt = Date.now()
  onProgress?.({ scanned: 0, phase: '读取目录结构' })

  const collected = await collect(root, onProgress)
  const detected = detectProjects(collected)
  const routes = await extractRoutes(root, collected.files, onProgress)
  const entities = await extractEntities(root, collected.files)
  const databaseTables = await extractTables(root, collected.files)

  const projectName = basename(root) || '未命名项目'

  const summary: ProjectSummary = {
    rootPath: root,
    projectName,
    scannedAt: new Date().toISOString(),
    projects: detected.projects.slice(0, 12),
    frontend: {
      frameworks: detected.frontendFrameworks,
      routes: routes.frontend,
      pages: detected.projects.filter((p) => p.type !== '后端').map((p) => p.path).slice(0, 30),
      components: collected.files
        .filter((file) => /(components?)\//i.test(file) && /\.(tsx|jsx|vue)$/.test(file))
        .map((file) => file.split('/').pop() ?? file)
        .slice(0, 40)
    },
    backend: {
      frameworks: detected.backendFrameworks,
      routes: routes.backend,
      services: collected.files
        .filter((file) => /(service|controller|handler|usecase)\//i.test(file))
        .map((file) => file.split('/').pop() ?? file)
        .slice(0, 40),
      entities
    },
    databases: detected.databases,
    infra: detected.infra,
    modules: detectModules(collected, detected.frontendFrameworks, detected.backendFrameworks),
    database_tables: databaseTables,
    stats: {
      scannedFiles: collected.files.length,
      durationMs: Date.now() - startedAt,
      truncated: collected.truncated,
      skippedDirs: collected.skippedDirs
    }
  }

  return { summary, files: collected.files }
}

/** 校验目录是否可作为项目根 */
export function isDirectory(path: string): boolean {
  try {
    return existsSync(path)
  } catch {
    return false
  }
}

/** 解析 SQL 建表语句中的列定义 */
export function parseSqlColumns(body: string): ScanColumn[] {
  const columns: ScanColumn[] = []
  for (const rawLine of body.split('\n')) {
    const line = rawLine.trim().replace(/,$/, '')
    if (!line) continue
    // 跳过约束行
    if (/^(primary|unique|key|index|constraint|foreign|check)\b/i.test(line)) continue

    const match = line.match(/^[`"']?([A-Za-z_][\w]*)[`"']?\s+([A-Za-z]+(?:\([^)]*\))?)/)
    if (!match) continue

    columns.push({
      name: match[1],
      type: match[2],
      nullable: !/not\s+null/i.test(line),
      primaryKey: /primary\s+key/i.test(line)
    })
  }
  return columns.slice(0, 40)
}

/**
 * 从代码中还原真实表结构：
 * SQL 建表语句 > Prisma > Django models > TypeORM / Sequelize
 */
async function extractTables(root: string, files: string[]): Promise<ScanTable[]> {
  const tables: ScanTable[] = []
  const seen = new Set<string>()

  const push = (table: ScanTable): void => {
    const key = table.name.toLowerCase()
    if (!table.name || table.columns.length === 0 || seen.has(key)) return
    seen.add(key)
    tables.push(table)
  }

  const readSafe = async (relativePath: string): Promise<string> => {
    try {
      const full = join(root, relativePath)
      const info = await stat(full)
      if (!info.isFile() || info.size > MAX_READ_BYTES) return ''
      return await readFile(full, 'utf-8')
    } catch {
      return ''
    }
  }

  // 1. SQL 建表语句（最接近真实库结构）
  for (const relativePath of files.filter((file) => /\.sql$/i.test(file)).slice(0, 40)) {
    const content = await readSafe(relativePath)
    if (!content) continue

    const re =
      /create\s+table\s+(?:if\s+not\s+exists\s+)?[`"']?([\w.]+)[`"']?\s*\(([\s\S]*?)\)\s*(?:engine|default\s+charset|comment|;|$)/gi
    let match
    while ((match = re.exec(content)) !== null) {
      const name = match[1].split('.').pop() ?? match[1]
      push({ name, source: relativePath, columns: parseSqlColumns(match[2]) })
    }
  }

  // 2. Prisma schema
  for (const relativePath of files.filter((file) => file.endsWith('.prisma')).slice(0, 5)) {
    const content = await readSafe(relativePath)
    if (!content) continue

    const re = /model\s+(\w+)\s*\{([\s\S]*?)\}/g
    let match
    while ((match = re.exec(content)) !== null) {
      const columns: ScanColumn[] = []
      for (const line of match[2].split('\n')) {
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('@@')) continue
        const column = trimmed.match(/^(\w+)\s+([\w[\]]+)/)
        if (column) {
          columns.push({
            name: column[1],
            type: column[2],
            primaryKey: /@id/.test(trimmed),
            nullable: !column[2].endsWith('?')
          })
        }
      }
      push({ name: match[1], source: relativePath, columns })
    }
  }

  // 3. Django models
  for (const relativePath of files.filter((file) => /models\.py$/i.test(file)).slice(0, 10)) {
    const content = await readSafe(relativePath)
    if (!content) continue

    const re = /class\s+(\w+)\s*\(\s*models\.Model\s*\)\s*:([\s\S]*?)(?=\nclass\s|\Z)/g
    let match
    while ((match = re.exec(content)) !== null) {
      const columns: ScanColumn[] = []
      for (const line of match[2].split('\n')) {
        const column = line.match(/^\s{4}(\w+)\s*=\s*models\.(\w+)/)
        if (column) {
          columns.push({
            name: column[1],
            type: column[2],
            primaryKey: column[2] === 'AutoField',
            nullable: /null\s*=\s*True/.test(line)
          })
        }
      }
      push({ name: match[1].toLowerCase(), source: relativePath, columns })
    }
  }

  // 4. TypeORM / Sequelize 实体
  for (const relativePath of files.filter((file) => /\.(ts|js)$/.test(file)).slice(0, 300)) {
    const content = await readSafe(relativePath)
    if (!content || !/@Entity|sequelize\.define/.test(content)) continue

    const entity = content.match(/@Entity\([^)]*\)\s*(?:export\s+)?class\s+(\w+)/)
    if (entity) {
      const columns: ScanColumn[] = []
      const columnRe = /@(?:Column|PrimaryGeneratedColumn|PrimaryColumn)\([^)]*\)\s*(?:\w+\s*:\s*)?(\w+)[!?:]/g
      let column
      while ((column = columnRe.exec(content)) !== null) {
        columns.push({ name: column[1], type: 'column' })
      }
      push({ name: entity[1], source: relativePath, columns })
    }

    const sequelize = content.match(/sequelize\.define\(\s*['"](\w+)['"]\s*,\s*\{([\s\S]*?)\n\s*\}/)
    if (sequelize) {
      const columns: ScanColumn[] = []
      const columnRe = /^\s{4}(\w+)\s*:\s*\{/gm
      let column
      while ((column = columnRe.exec(sequelize[2])) !== null) {
        columns.push({ name: column[1], type: 'column' })
      }
      push({ name: sequelize[1], source: relativePath, columns })
    }
  }

  return tables.slice(0, 60)
}
