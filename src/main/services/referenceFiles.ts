import { readFile, stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { TextDecoder } from 'node:util'
import * as XLSX from 'xlsx'
import { MAX_REFERENCE_FILE_BYTES } from '@shared/constants'
import type { ReferenceFile } from '@shared/requirement/types'

/** 单个参考文件读取后的内容 */
export interface ReferenceContent {
  name: string
  text: string
  /** 截断等提示 */
  note?: string
  /** 读取失败原因 */
  error?: string
}

const MAX_CHARS_PER_FILE = 6000
const MAX_CHARS_TOTAL = 18000
/** 表格最多读取的行数，避免整张大表塞进提示词 */
const MAX_ROWS = 60

const SHEET_EXTENSIONS = new Set(['.xlsx', '.xls', '.xlsm'])
const TEXT_EXTENSIONS = new Set(['.csv', '.tsv', '.txt', '.md', '.json'])

/** 优先按 UTF-8 解码，失败时回退 GBK（中文 Windows 导出的 CSV 常见） */
function decodeText(buffer: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return new TextDecoder('gbk').decode(buffer)
  }
}

/** 读取 Excel：每个工作表转成 CSV 文本，只取前若干行 */
async function readWorkbook(path: string): Promise<string> {
  const buffer = await readFile(path)
  const workbook = XLSX.read(buffer, { type: 'buffer', sheetRows: MAX_ROWS + 1 })
  const blocks: string[] = []
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name]
    if (!sheet) continue
    const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false }).trim()
    if (!csv) continue
    blocks.push(`### 工作表：${name}\n${csv}`)
  }
  return blocks.join('\n\n')
}

/** 文本类文件：表格类按行截取，其余按字符截取 */
function readPlainText(text: string, ext: string): string {
  const normalized = text.replace(/\r\n/g, '\n')
  if (ext === '.csv' || ext === '.tsv') {
    return normalized.split('\n').slice(0, MAX_ROWS).join('\n')
  }
  return normalized
}

function truncate(text: string, limit: number): { text: string; truncated: boolean } {
  if (text.length <= limit) return { text, truncated: false }
  return { text: text.slice(0, limit), truncated: true }
}

/**
 * 分析时读取参考文件内容：
 * 逐个读取，单文件与总量都有上限，超出部分截断并标注，失败不影响整体分析
 */
export async function buildReferenceContents(
  files: ReferenceFile[],
  onStage?: (text: string) => void
): Promise<ReferenceContent[]> {
  const valid = files.filter((file) => file && typeof file.path === 'string' && file.path.trim())
  const results: ReferenceContent[] = []
  let budget = MAX_CHARS_TOTAL

  for (let index = 0; index < valid.length; index += 1) {
    const file = valid[index]
    onStage?.(`正在读取参考文件 ${index + 1}/${valid.length}：${file.name}`)

    if (budget <= 0) {
      results.push({ name: file.name, text: '', error: '已达参考内容总字数上限，本次未读取' })
      continue
    }

    try {
      const info = await stat(file.path)
      if (!info.isFile()) throw new Error('不是有效文件')
      if (info.size > MAX_REFERENCE_FILE_BYTES) {
        throw new Error(`文件超过 ${Math.round(MAX_REFERENCE_FILE_BYTES / 1024 / 1024)}MB`)
      }

      const ext = extname(file.path).toLowerCase()
      let rawText: string
      if (SHEET_EXTENSIONS.has(ext)) {
        rawText = await readWorkbook(file.path)
      } else if (TEXT_EXTENSIONS.has(ext)) {
        rawText = readPlainText(decodeText(await readFile(file.path)), ext)
      } else {
        throw new Error(`暂不支持 ${ext || '该'} 格式`)
      }

      if (!rawText.trim()) {
        results.push({ name: file.name, text: '', error: '文件内容为空' })
        continue
      }

      const limited = truncate(rawText.trim(), Math.min(MAX_CHARS_PER_FILE, budget))
      budget -= limited.text.length
      results.push({
        name: file.name,
        text: limited.text,
        note: limited.truncated ? `内容较长，仅截取前 ${limited.text.length} 字` : undefined
      })
    } catch (error) {
      results.push({ name: file.name, text: '', error: (error as Error).message })
    }
  }

  return results
}
