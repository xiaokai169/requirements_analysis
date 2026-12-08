import { describe, expect, it } from 'vitest'
import { parseSqlColumns, scanProject } from '../../src/main/services/scanner'

describe('项目扫描', () => {
  it(
    '能识别当前仓库的技术栈与主要模块',
    async () => {
      const summary = await scanProject(process.cwd())

      expect(summary.projectName).toBeTruthy()
      expect(summary.stats.scannedFiles).toBeGreaterThan(10)
      expect(summary.projects.length).toBeGreaterThan(0)
      expect(Array.isArray(summary.database_tables)).toBe(true)

      const frameworks = [...summary.frontend.frameworks, ...summary.backend.frameworks].join(',')
      expect(frameworks).toContain('React')
      expect(summary.modules.some((module) => module.name === 'src')).toBe(true)

      // 扫描不能把依赖目录算进去
      expect(summary.stats.skippedDirs).toBeGreaterThan(0)
    },
    30000
  )

  it('能解析 SQL 建表语句中的列定义', () => {
    const columns = parseSqlColumns(
      [
        '`id` bigint NOT NULL AUTO_INCREMENT,',
        '`user_id` bigint NOT NULL,',
        '`amount` decimal(10,2) DEFAULT NULL,',
        '`status` tinyint NOT NULL DEFAULT 0,',
        'PRIMARY KEY (`id`),',
        'KEY `idx_user` (`user_id`)'
      ].join('\n')
    )

    const names = columns.map((column) => column.name)
    expect(names).toContain('id')
    expect(names).toContain('user_id')
    expect(names).toContain('status')
    expect(columns.some((column) => column.name === 'amount' && column.type.startsWith('decimal'))).toBe(true)
    // 约束行不应被当成字段
    expect(names).not.toContain('PRIMARY')
    expect(names).not.toContain('KEY')
  })
})
