import { spawnSync } from 'node:child_process'
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import https from 'node:https'
import { basename, join } from 'node:path'

/**
 * 一条命令发版（参照 deploye 的发布方式）：
 * 自增版本 -> 单测 -> 构建 -> 打包（--publish never）-> 提交推送
 * -> 创建 GitHub Release -> 上传 exe / blockmap / latest.yml
 *
 * 应用端由 electron-updater 读取 latest.yml 完成检查更新、下载与安装。
 *
 * 用法：
 *   npm run release               # patch 自增，例如 0.2.3 -> 0.2.4
 *   npm run release:minor
 *   npm run release:major
 *   npm run release:resume        # 不递增版本，复用已打包产物续传
 *   npm run release:dry           # 只打印步骤，不修改任何东西
 */

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const noBump = args.includes('--no-bump')
const level = args.includes('--major') ? 'major' : args.includes('--minor') ? 'minor' : 'patch'

function fail(message) {
  console.error(`\n✗ ${message}`)
  process.exit(1)
}

function run(label, command, commandArgs, options = {}) {
  console.log(`\n> ${label}`)
  const result = spawnSync(command, commandArgs, {
    stdio: 'inherit',
    shell: false,
    env: process.env,
    ...options
  })
  if (result.status !== 0) {
    fail(`${label}失败（退出码 ${result.status ?? '未知'}）`)
  }
}

function capture(command, commandArgs) {
  const result = spawnSync(command, commandArgs, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    shell: false
  })
  if (result.status !== 0) throw new Error(`${command} 执行失败`)
  return (result.stdout ?? '').trim()
}

/** 文件大小展示 */
function formatBytes(bytes) {
  if (!bytes) return '0B'
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`
}

/** 上传进度：终端里单行刷新，非终端每 10% 打一行 */
function createProgress(label, total) {
  const width = 32
  let lastPercent = -1
  let lastAt = 0

  return {
    update(sent) {
      const percent = total > 0 ? Math.min(100, Math.floor((sent / total) * 100)) : 0
      const now = Date.now()
      if (percent === lastPercent && now - lastAt < 200) return
      if (percent === lastPercent && !process.stdout.isTTY) return

      lastPercent = percent
      lastAt = now
      const filled = Math.round((percent / 100) * width)
      const bar = `${'█'.repeat(filled)}${'░'.repeat(width - filled)}`
      const line = `  ${label} [${bar}] ${String(percent).padStart(3)}%  ${formatBytes(sent)} / ${formatBytes(total)}`

      if (process.stdout.isTTY) {
        process.stdout.write(`\r${line}`)
      } else if (percent % 10 === 0) {
        console.log(line)
      }
    },
    finish() {
      if (process.stdout.isTTY) process.stdout.write('\n')
    }
  }
}

/** 上传单个文件到 GitHub Release，实时输出进度 */
function uploadAsset({ repo, releaseId, file, token }) {
  return new Promise((resolve, reject) => {
    const name = basename(file)
    const size = statSync(file).size
    const progress = createProgress(name, size)

    const request = https.request(
      {
        method: 'POST',
        hostname: 'uploads.github.com',
        path: `/repos/${repo}/releases/${releaseId}/assets?name=${encodeURIComponent(name)}`,
        headers: {
          Authorization: `token ${token}`,
          'Content-Type': 'application/octet-stream',
          'Content-Length': size,
          'User-Agent': 'requirement-translator-release'
        }
      },
      (response) => {
        let body = ''
        response.on('data', (chunk) => {
          body += chunk
        })
        response.on('end', () => {
          progress.finish()
          if (response.statusCode && response.statusCode >= 200 && response.statusCode < 300) {
            console.log(`  ✓ ${name}`)
            resolve(body)
          } else {
            reject(new Error(`上传 ${name} 失败（HTTP ${response.statusCode}）：${body.slice(0, 200)}`))
          }
        })
      }
    )

    request.on('error', (error) => {
      progress.finish()
      reject(error)
    })

    const stream = createReadStream(file)
    let sent = 0
    stream.on('data', (chunk) => {
      sent += chunk.length
      progress.update(sent)
    })
    stream.on('error', reject)
    stream.pipe(request)
  })
}

/** 列出 Release 已有资产 */
function listReleaseAssets(repo, releaseId) {
  try {
    const raw = capture('gh', [
      'api',
      `repos/${repo}/releases/${releaseId}/assets`,
      '--jq',
      '.[] | "\\(.id)\\t\\(.name)"'
    ])
    return raw
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const [id, name] = line.split('\t')
        return { id, name }
      })
  } catch {
    return []
  }
}

/** 上传全部资产：同名先删后传，等价于 gh release upload --clobber */
async function uploadAssets(repo, tag, files) {
  const token = process.env.GH_TOKEN || capture('gh', ['auth', 'token'])
  if (!token) fail('未找到 GitHub Token，无法上传资产')

  const releaseId = capture('gh', ['api', `repos/${repo}/releases/tags/${tag}`, '--jq', '.id'])
  const existing = listReleaseAssets(repo, releaseId)

  for (const file of files) {
    const name = basename(file)
    const duplicate = existing.find((asset) => asset.name === name)
    if (duplicate) {
      console.log(`\n> 覆盖已有资产 ${name}`)
      spawnSync('gh', ['api', '-X', 'DELETE', `repos/${repo}/releases/assets/${duplicate.id}`], {
        stdio: 'ignore'
      })
    } else {
      console.log(`\n> 上传 ${name}`)
    }
    await uploadAsset({ repo, releaseId, file, token })
  }
}

/** 计算下一个版本号 */
function nextVersion(current, type) {
  const nums = current.split('.').map((part) => Number.parseInt(part, 10) || 0)
  while (nums.length < 3) nums.push(0)
  if (type === 'major') {
    nums[0] += 1
    nums[1] = 0
    nums[2] = 0
  } else if (type === 'minor') {
    nums[1] += 1
    nums[2] = 0
  } else {
    nums[2] += 1
  }
  return `${nums[0]}.${nums[1]}.${nums[2]}`
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const current = pkg.version
const version = noBump ? current : nextVersion(current, level)
const tag = `v${version}`

console.log(
  `\n版本：${current}${noBump ? '（续发，不递增）' : ` -> ${version}`}　tag：${tag}${dryRun ? '　[dry-run]' : ''}`
)

if (dryRun) {
  console.log('\n步骤：自增版本 -> 单测 -> 构建 -> 打包 -> 提交推送 -> 创建 Release -> 上传安装包与 latest.yml')
  console.log('dry-run 结束，未修改任何文件')
  process.exit(0)
}

// 1. 自增版本
if (!noBump) {
  run('递增版本号', 'npm', ['version', version, '--no-git-tag-version', '--allow-same-version'], {
    shell: true
  })
}

// 2. 单测
run('运行单元测试', 'npx', ['vitest', 'run'], { shell: true })

// 3. 构建与打包：--publish never 保证只本地产出，同时生成 latest.yml
run('构建主进程与渲染进程', 'npx', ['electron-vite', 'build'], { shell: true })
run('打包 Windows 安装包', 'npx', ['electron-builder', '--win', 'nsis', '--publish', 'never'], {
  shell: true
})

// 4. 校验产物
const exe = join('dist', `${pkg.name}-${version}-x64.exe`)
const blockmap = `${exe}.blockmap`
const latest = join('dist', 'latest.yml')

if (!existsSync(exe)) {
  const files = readdirSync('dist').filter((file) => file.endsWith('.exe'))
  fail(`未找到安装包 ${exe}\n  dist 中的 exe：${files.join('、') || '无'}`)
}
if (!existsSync(latest)) {
  fail('未生成 latest.yml，请确认 electron-builder.yml 中配置了 publish')
}

// 5. 提交并推送
run('暂存改动', 'git', ['add', '-A'])
const status = capture('git', ['status', '--porcelain'])
if (status) {
  run('提交版本变更', 'git', ['commit', '-m', `chore(release): ${tag}`])
} else {
  console.log('\n> 没有需要提交的改动，跳过提交')
}
run('推送代码', 'git', ['push', 'origin', 'HEAD'])

// 6. 从 origin 解析 GitHub 仓库
let repo
try {
  const remote = capture('git', ['remote', 'get-url', 'origin'])
  const match = remote.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?$/)
  if (!match) throw new Error(remote)
  repo = `${match[1]}/${match[2]}`
} catch {
  fail('无法从 git remote 解析 GitHub 仓库，请确认已关联 origin')
}

// 7. 创建 Release（已存在则复用，避免 422）
let existingTags = []
try {
  existingTags = capture('gh', [
    'release',
    'list',
    '--repo',
    repo,
    '--limit',
    '200',
    '--json',
    'tagName',
    '--jq',
    '.[].tagName'
  ])
    .split(/\r?\n/)
    .filter(Boolean)
} catch {
  existingTags = []
}

if (existingTags.includes(tag)) {
  console.log(`\n> Release ${tag} 已存在，将覆盖上传资产`)
} else {
  run('创建 GitHub Release', 'gh', [
    'release',
    'create',
    tag,
    '--repo',
    repo,
    '--title',
    tag,
    '--notes',
    `Release ${version}. Windows installer is attached below.`,
    '--latest'
  ])
}

// 8. 上传安装包、增量包与更新元数据
const assets = [exe, latest]
if (existsSync(blockmap)) assets.push(blockmap)

// 上传阶段用自研实现，带实时进度条；gh release upload 不输出可读进度
console.log('\n> 上传安装包与更新元数据')
try {
  await uploadAssets(repo, tag, assets)
} catch (error) {
  fail(`上传失败：${error instanceof Error ? error.message : String(error)}`)
}

// 上传后确认每个资产都挂到了 Release 上
const uploadedNames = capture('gh', [
  'release',
  'view',
  tag,
  '--repo',
  repo,
  '--json',
  'assets',
  '--jq',
  '.assets[].name'
])
  .split(/\r?\n/)
  .filter(Boolean)
for (const file of assets) {
  const name = basename(file)
  if (!uploadedNames.includes(name)) fail(`资产未出现在 Release 中：${name}`)
}

console.log(
  `\n✓ 已发布 ${tag}：https://github.com/${repo}/releases/tag/${tag}\n` +
    '  应用端会读取 latest.yml 完成检查更新与安装。'
)
