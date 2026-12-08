import { readFile, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import type { ProjectEntry, ProjectRole, ProjectSummary } from '@shared/requirement/types'
import { scanProjectDetailed } from './scanner'

export interface CodeSnippet {
  path: string
  content: string
}

/** 分析时构建的项目上下文：结构摘要 + 与需求相关的代码片段 */
export interface ProjectDigestEntry {
  name: string
  rootPath: string
  role: ProjectRole
  notes?: string
  summary: ProjectSummary
  snippets: CodeSnippet[]
}

const STOP_WORDS = new Set([
  '这个',
  '那个',
  '我们',
  '你们',
  '可以',
  '需要',
  '增加',
  '优化',
  '支持',
  '功能',
  '一下',
  '然后',
  '以及',
  '进行',
  '一个',
  '哪些',
  '什么',
  '怎么',
  '因为',
  '所以',
  '目前',
  '现在',
  '如果',
  '还要',
  '不要',
  '就是',
  '还有',
  '能够',
  '希望',
  '最好',
  '直接',
  '相关',
  'the',
  'and',
  'for',
  'with',
  'that',
  'this'
])

/** 从需求原文提取用于匹配文件路径的关键词 */
export function extractKeywords(text: string): string[] {
  const tokens = text.match(/[\u4e00-\u9fa5]{2,6}|[A-Za-z][A-Za-z0-9_-]{2,}/g) ?? []
  const counts = new Map<string, number>()

  for (const token of tokens) {
    const word = token.toLowerCase()
    if (STOP_WORDS.has(word)) continue
    counts.set(word, (counts.get(word) ?? 0) + 1)
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .map(([word]) => word)
    .slice(0, 16)
}

const MAX_SNIPPETS_PER_PROJECT = 3
const MAX_SNIPPETS_TOTAL = 8
const MAX_SNIPPET_CHARS = 6000
const MAX_SNIPPET_LINES = 160
const MAX_FILE_BYTES = 512 * 1024

/** 按需求关键词给文件打分，命中越多越靠前 */
function scoreFile(file: string, keywords: string[]): number {
  const lower = file.toLowerCase()
  let score = 0
  for (const keyword of keywords) {
    if (lower.includes(keyword)) score += 2
  }
  if (/(test|spec|__tests__|\.d\.ts|\.config\.|\.min\.)/i.test(file)) score -= 5
  if (/(mock|fixture|seed|snapshot)/i.test(file)) score -= 2
  // 表结构相关文件权重更高，保证库结构能被读到
  if (/\.sql$/i.test(file)) score += 4
  if (/schema\.prisma$/i.test(file)) score += 4
  if (/models\.py$/i.test(file)) score += 3
  if (/(entity|model|schema)/i.test(file) && /\.(java|ts|go|py)$/.test(file)) score += 2
  if (/\.(tsx|vue|java|py|go)$/i.test(file)) score += 1
  else if (/\.(ts|js)$/i.test(file)) score += 0.5
  return score
}

async function readSnippet(root: string, relativePath: string): Promise<CodeSnippet | null> {
  try {
    const full = join(root, relativePath)
    const info = await stat(full)
    if (!info.isFile() || info.size > MAX_FILE_BYTES) return null

    const raw = await readFile(full, 'utf-8')
    const content = raw.split('\n').slice(0, MAX_SNIPPET_LINES).join('\n').slice(0, MAX_SNIPPET_CHARS)
    if (!content.trim()) return null
    return { path: relativePath, content }
  } catch {
    return null
  }
}

/** 单个项目读取失败时的空摘要，保证整体分析不中断 */
function emptySummary(rootPath: string, name: string): ProjectSummary {
  return {
    rootPath,
    projectName: name,
    scannedAt: new Date().toISOString(),
    projects: [],
    frontend: { frameworks: [], routes: [], pages: [], components: [] },
    backend: { frameworks: [], routes: [], services: [], entities: [] },
    databases: [],
    infra: [],
    modules: [],
    database_tables: [],
    stats: { scannedFiles: 0, durationMs: 0, truncated: false, skippedDirs: 0 }
  }
}

/**
 * 分析前构建项目上下文：
 * 1. 读取目录结构（只在分析时执行，添加目录时不做任何读取）
 * 2. 用需求关键词匹配文件名，挑出最相关的少量源码片段
 */
export async function buildProjectDigest(
  projects: ProjectEntry[],
  requirement: string,
  onStage?: (text: string) => void
): Promise<ProjectDigestEntry[]> {
  const keywords = extractKeywords(requirement)
  const digest: ProjectDigestEntry[] = []
  let budget = MAX_SNIPPETS_TOTAL

  // 过滤掉历史数据里没有路径的旧条目，避免读取时报错
  const validProjects = projects.filter(
    (entry) => entry && typeof entry.rootPath === 'string' && entry.rootPath.trim().length > 0
  )

  for (let index = 0; index < validProjects.length; index += 1) {
    const entry = validProjects[index]
    const name = basename(entry.rootPath) || entry.rootPath
    onStage?.(`正在读取项目 ${index + 1}/${validProjects.length}：${name}`)

    let summary: ProjectSummary
    let files: string[] = []
    let readError = ''
    try {
      const result = await scanProjectDetailed(entry.rootPath)
      summary = result.summary
      files = result.files
    } catch (error) {
      summary = emptySummary(entry.rootPath, name)
      readError = (error as Error).message
    }

    const snippets: CodeSnippet[] = []
    if (!readError && budget > 0 && keywords.length > 0) {
      const candidates = files
        .map((file) => ({ file, score: scoreFile(file, keywords) }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, Math.min(MAX_SNIPPETS_PER_PROJECT, budget))

      for (const candidate of candidates) {
        const snippet = await readSnippet(entry.rootPath, candidate.file)
        if (snippet) {
          snippets.push(snippet)
          budget -= 1
        }
        if (budget <= 0) break
      }
    }

    const note = readError
      ? `${entry.notes ? `${entry.notes}；` : ''}目录读取失败：${readError}`
      : entry.notes

    digest.push({
      name,
      rootPath: entry.rootPath,
      role: entry.role,
      notes: note,
      summary,
      snippets
    })
  }

  return digest
}
