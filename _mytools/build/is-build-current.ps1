# Decide whether the last recorded desktop build succeeded for the given HEAD.
#
# Exit 0 only when $DSH_HOME\build\last-build.json records a complete, successful
# desktop build for this exact revision. Anything missing, unreadable, failed,
# unfinished or built from another revision exits 1. update-and-build.bat uses
# that to continue with a build after a failed run or after a merge conflict was
# resolved by hand, even though the upstream merge then finds no new commit.

param(
    [Parameter(Mandatory = $true)][string]$Revision
)

$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'resolve-dsh-home.ps1')

$statePath = Join-Path (Join-Path (Resolve-DshHome) 'build') 'last-build.json'
if (-not (Test-Path -LiteralPath $statePath)) { exit 1 }

try {
    $last = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
} catch {
    # An unreadable record cannot prove this HEAD was built; let the caller build again.
    exit 1
}

if ($null -eq $last) { exit 1 }
$sameRevision = [string]::Equals(([string]$last.revision).Trim(), $Revision.Trim(), [StringComparison]::OrdinalIgnoreCase)
$current = $last.ok -eq $true -and [int]$last.exitCode -eq 0 -and [string]$last.step -eq 'done' -and [string]$last.mode -eq 'desktop' -and $sameRevision
if ($current) { exit 0 }
exit 1
