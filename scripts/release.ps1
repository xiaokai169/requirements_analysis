<#
  一条命令发版：递增版本 -> 单元测试 -> 打包 -> 提交推送 -> 发布 GitHub Release 并上传安装包

  用法：
    npm run release                 # patch 递增，例如 0.2.2 -> 0.2.3
    npm run release:minor           # minor 递增
    npm run release:major           # major 递增
    npm run release -- -DryRun      # 只打印将执行的步骤，不修改任何文件
#>
param(
  [ValidateSet('patch', 'minor', 'major')]
  [string]$Bump = 'patch',
  # 不递增版本，直接用当前版本重新打包/发布（用于上次发版中断后续传）
  [switch]$NoBump,
  [switch]$DryRun
)

# 注意：不能用 Stop。gh / git 把提示信息写到 stderr，Stop 模式会把它当成
# 终止错误（例如 gh release view 查询不存在的 tag），导致脚本中途被中断。
# 这里统一改用退出码判断每一步是否成功。
$ErrorActionPreference = 'Continue'

# 切到仓库根目录，保证 npm / git / gh 都在正确位置执行
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

$repo = 'xiaokai169/requirements_analysis'

function Step([string]$text) {
  Write-Host "`n==> $text" -ForegroundColor Cyan
}

# ---------- 1. 计算新版本 ----------
$pkg = Get-Content package.json -Raw -Encoding UTF8 | ConvertFrom-Json
$current = $pkg.version
$nums = @($current.Split('.') | ForEach-Object { [int]$_ })
if ($nums.Count -lt 3) { throw "版本号格式不正确：$current" }

if ($NoBump) {
  $next = $current
} else {
  switch ($Bump) {
    'major' { $nums[0]++; $nums[1] = 0; $nums[2] = 0 }
    'minor' { $nums[1]++; $nums[2] = 0 }
    default { $nums[2]++ }
  }
  $next = "$($nums[0]).$($nums[1]).$($nums[2])"
}
$tag = "v$next"
$asset = "dist/$($pkg.name)-$next-x64.exe"

Step "发版版本：$current -> $next（tag $tag）"
if ($DryRun) {
  Write-Host 'DryRun 模式：只演示步骤，不会修改文件、不会提交、不会发布' -ForegroundColor Yellow
}

# ---------- 2. 递增版本 ----------
if (-not $NoBump -and -not $DryRun) {
  Step "更新 package.json 与 package-lock.json 的版本号"
  npm version $next --no-git-tag-version --allow-same-version | Out-Null
  if ($LASTEXITCODE -ne 0) { throw '版本号更新失败' }
}

# ---------- 3. 单测 + 打包 ----------
$reuseAsset = $NoBump -and (Test-Path $asset)
if ($reuseAsset) {
  Step "续发模式：复用已有安装包 $asset"
} else {
  Step '运行单元测试'
  if (-not $DryRun) {
    npx vitest run
    if ($LASTEXITCODE -ne 0) { throw '单元测试未通过，已中止发版' }
  }

  Step '打包 Windows 安装包'
  if (-not $DryRun) {
    npm run build:win
    if ($LASTEXITCODE -ne 0) { throw '打包失败，已中止发版' }
    if (-not (Test-Path $asset)) { throw "没有找到安装包：$asset" }
  }
}

# ---------- 4. 提交并推送 ----------
Step '提交并推送代码'
if (-not $DryRun) {
  git add -A
  $changed = git status --porcelain
  if ($changed) {
    git commit -m "chore(release): $tag" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw '提交失败' }
  } else {
    Write-Host '没有需要提交的改动，跳过提交' -ForegroundColor Yellow
  }

  git push origin HEAD
  if ($LASTEXITCODE -ne 0) { throw '推送失败' }
}

# ---------- 5. 发布 GitHub Release ----------
Step '发布 GitHub Release 并上传安装包'
if (-not $DryRun) {
  # 说明文案用英文，避免 Windows 控制台代码页导致 gh 参数乱码
  $notes = "Release $next. Windows installer is attached below."

  # 用 release 列表判断同名 tag 是否存在：gh release view 对不存在的 tag
  # 退出码不可靠（--json 模式下会误判为存在），列表判断更稳妥
  $existingTags = @(gh release list --limit 200 --json tagName --jq '.[].tagName' 2>$null)
  if ($existingTags -contains $tag) {
    Write-Host "已存在同名 Release，先删除以便重新发布" -ForegroundColor Yellow
    gh release delete $tag --yes --cleanup-tag
    if ($LASTEXITCODE -ne 0) { throw '删除旧的 Release 失败' }
  }

  # 直接创建正式 Release 再上传附件：Draft 在无 tag 时可能被清理，
  # 导致上传接口 404。上传失败则回滚删除该 Release，避免留下无附件的版本。
  gh release create $tag --title $tag --notes $notes
  if ($LASTEXITCODE -ne 0) { throw '创建 Release 失败' }

  gh release upload $tag $asset --clobber
  if ($LASTEXITCODE -ne 0) {
    Write-Host '安装包上传失败，回滚删除本次 Release' -ForegroundColor Yellow
    gh release delete $tag --yes --cleanup-tag | Out-Null
    throw '上传安装包失败'
  }

  # 校验附件确实挂到了 Release 上，避免应用检查到新版本却没有下载地址
  $assetName = Split-Path $asset -Leaf
  $assets = @(gh release view $tag --json assets --jq '.assets[].name' 2>$null)
  if (-not ($assets -contains $assetName)) { throw '安装包未出现在 Release 中，请重试' }
}

Step '完成'
if ($DryRun) {
  Write-Host "DryRun 结束：正式执行会打包 $asset 并发布 $tag" -ForegroundColor Yellow
} else {
  Write-Host "发布地址：https://github.com/$repo/releases/tag/$tag"
  Write-Host '已安装旧版本的用户，启动后会在状态栏看到更新提示。'
}
