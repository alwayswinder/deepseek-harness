# 给 CUA helper 的输出目录设置 High 完整性标签。
#
# 背景：DSH 的 Windows 沙箱把工作区目录标记为 Low（S-1-16-4096）以便限制写入。
# NTFS 的完整性标签会被可执行文件继承：从带 Low 标签的目录启动的 exe 会以 Low
# 运行，而 UIPI 不允许 Low 进程读取或操作 Medium/High 的目标应用窗口。
# cua-windows 的 helper 恰好构建在工作区内，于是拿不到目标窗口（截图被拒、
# ShellWindows 激活失败）。
#
# 做法：给 native/bin 目录本身设置显式 High 标签并向下继承，这样之后每次
# dotnet publish 覆盖生成的文件都会继承 High，而不是仓库根目录的 Low。
[CmdletBinding()]
param(
    # 仓库根目录；默认从脚本位置（_mytools/build）向上两级推导。
    [string]$RepositoryRoot
)

$ErrorActionPreference = 'Stop'

if (-not $RepositoryRoot) {
    $RepositoryRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
}

if ($env:OS -ne 'Windows_NT') {
    Write-Verbose 'fix-cua-integrity: not Windows, nothing to do'
    return
}

$native = Join-Path $RepositoryRoot 'packages/computer-use/cua-windows/native'
if (-not (Test-Path -LiteralPath $native)) {
    Write-Verbose "fix-cua-integrity: no cua-windows native sources at $native, skipping"
    return
}

$bin = Join-Path $native 'bin'
# DSH 启动后才会用 .NET SDK 在 native/bin 下自动构建 helper。若启动时该目录
# 还不存在，先建好带 High 继承的 bin 目录（native/.gitignore 已忽略它），
# 让随后生成的 helper 继承 High；否则它会继承仓库的 Low 标签，在 UIPI 下
# 无法操作正常窗口。bin 的父目录 native 不存在时说明此 checkout 没有该包。
if (-not (Test-Path -LiteralPath $bin)) {
    [System.IO.Directory]::CreateDirectory($bin) | Out-Null
    Write-Verbose "fix-cua-integrity: created helper output root at $bin"
}

# 显式设置会在已有继承 ACE 之外写入一条 ACE；重复执行是幂等的。
$output = & icacls $bin /setintegritylevel '(OI)(CI)High' 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Warning "fix-cua-integrity: icacls failed for ${bin}: $output"
}
