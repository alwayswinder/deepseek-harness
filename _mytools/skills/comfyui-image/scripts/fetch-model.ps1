<#
.SYNOPSIS
Download a large model file with parallel HTTP range requests.

.DESCRIPTION
Splits the file into equal byte ranges, downloads each range with curl, then
concatenates the parts. Intended for hosts that throttle single connections
(hf-mirror.com, HuggingFace, Civitai) on a slow link.

Part files are kept next to the output as "<OutFile>.partN", so an interrupted
run can be resumed by re-running the same command: parts that already have the
expected size are skipped.

.EXAMPLE
& .\fetch-model.ps1 -Url "https://hf-mirror.com/LyliaEngine/waiIllustriousSDXL_v170/resolve/main/waiIllustriousSDXL_v170.safetensors" -OutFile "D:\AI\ComfyUI\ComfyUI\models\checkpoints\waiIllustriousSDXL_v170.safetensors"
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$Url,

    [Parameter(Mandatory = $true)]
    [string]$OutFile,

    [int]$Threads = 8
)

$ErrorActionPreference = 'Stop'
# curl.exe ships with Windows 10 1803+; resolve it from the system drive rather
# than assuming C:, so the script also runs where Windows lives elsewhere.
$curl = Join-Path $env:SystemRoot 'System32\curl.exe'
if (-not (Test-Path -LiteralPath $curl)) { $curl = 'curl' }

# ---- resolve the total length ---------------------------------------------
$head = & $curl -sIL --max-time 60 $Url | Out-String
$lenMatch = [regex]::Matches($head, '(?im)^content-length:\s*(\d+)\s*$')
if ($lenMatch.Count -eq 0) { throw "no content-length in response headers for $Url" }
$len = [long]$lenMatch[$lenMatch.Count - 1].Groups[1].Value
if ($len -le 0) { throw "server returned content-length 0 for $Url" }

$dir = Split-Path -Parent $OutFile
if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }

if ((Test-Path -LiteralPath $OutFile) -and (Get-Item -LiteralPath $OutFile).Length -eq $len) {
    "already complete: $OutFile ($([math]::Round($len / 1GB, 2)) GB)"
    return
}

# ---- plan the ranges ------------------------------------------------------
$chunk = [long][math]::Ceiling($len / $Threads)
$parts = for ($i = 0; $i -lt $Threads; $i++) {
    $start = [long]($i * $chunk)
    if ($start -ge $len) { break }
    $end = [long][math]::Min($len - 1, $start + $chunk - 1)
    [pscustomobject]@{
        Index = $i
        Start = $start
        End   = $end
        Size  = $end - $start + 1
        File  = "$OutFile.part$i"
    }
}

"downloading $([math]::Round($len / 1GB, 2)) GB in $($parts.Count) ranges -> $OutFile"

$sw = [System.Diagnostics.Stopwatch]::StartNew()
$jobs = @()
foreach ($part in $parts) {
    $have = 0
    if (Test-Path -LiteralPath $part.File) { $have = [long](Get-Item -LiteralPath $part.File).Length }
    if ($have -eq $part.Size) { continue }
    if ($have -gt $part.Size) { Remove-Item -LiteralPath $part.File -Force; $have = 0 }
    $from = $part.Start + $have
    $chunkFile = "$($part.File).chunk"
    Remove-Item -LiteralPath $chunkFile -Force -ErrorAction SilentlyContinue
    $proc = Start-Process -FilePath $curl -PassThru -NoNewWindow -ArgumentList @(
        '-sS', '-L', '--retry', '5', '--retry-delay', '5',
        '-r', "$from-$($part.End)",
        '-o', $chunkFile, $Url
    )
    $jobs += [pscustomobject]@{ Proc = $proc; Part = $part; Chunk = $chunkFile; Have = $have }
}

foreach ($j in $jobs) {
    $j.Proc.WaitForExit()
    if ($j.Proc.ExitCode -ne 0) { throw "curl part failed with exit $($j.Proc.ExitCode)" }
}

# Append the downloaded chunk behind whatever the part already had.
foreach ($j in $jobs) {
    if ($j.Have -gt 0) {
        $merged = "$($j.Part.File).merged"
        $cmdLine = 'copy /b "' + $j.Part.File + '"+"' + $j.Chunk + '" "' + $merged + '" >nul'
        & cmd.exe /c $cmdLine
        if ($LASTEXITCODE -ne 0) { throw "copy /b append failed for $($j.Part.File)" }
        Move-Item -LiteralPath $merged -Destination $j.Part.File -Force
        Remove-Item -LiteralPath $j.Chunk -Force -ErrorAction SilentlyContinue
    } else {
        Move-Item -LiteralPath $j.Chunk -Destination $j.Part.File -Force
    }
}

# ---- verify and merge -----------------------------------------------------
$short = $parts | Where-Object {
    (-not (Test-Path -LiteralPath $_.File)) -or ((Get-Item -LiteralPath $_.File).Length -ne $_.Size)
}
if ($short) {
    $short | ForEach-Object { "short part: $($_.File) $((Get-Item -LiteralPath $_.File).Length) / $($_.Size)" }
    throw "some parts are incomplete; re-run the same command to resume"
}

$list = ($parts | ForEach-Object { '"' + $_.File + '"' }) -join '+'
$target = '"' + $OutFile + '"'
$copyCmd = "copy /b $list $target >nul"
& cmd.exe /c $copyCmd
if ($LASTEXITCODE -ne 0) { throw "copy /b failed with exit $LASTEXITCODE" }

if ((Get-Item -LiteralPath $OutFile).Length -ne $len) {
    throw "merged size $((Get-Item -LiteralPath $OutFile).Length) != expected $len"
}

foreach ($p in $parts) { Remove-Item -LiteralPath $p.File -Force -ErrorAction SilentlyContinue }
$sw.Stop()
"ok: $OutFile  $([math]::Round($len / 1GB, 2)) GB  $([math]::Round($sw.Elapsed.TotalMinutes, 1)) min  ($([math]::Round($len / 1MB / $sw.Elapsed.TotalSeconds, 2)) MB/s)"
