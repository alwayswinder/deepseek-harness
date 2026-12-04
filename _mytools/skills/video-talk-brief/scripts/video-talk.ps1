# Build a transcript and a title/speaker header for a talk or tutorial video.
#
# One call goes from a link (or a local media file) to a timestamped transcript:
#   1. Bilibili: video metadata + the DASH audio track (no login needed)
#   2. other hosts: yt-dlp audio-only when it is installed
#   3. Whisper (local GPU/CPU) turns the audio into .txt/.srt/.segments.json
#
# The script prints one JSON object to stdout; all progress goes to stderr.
#
#   .\video-talk.ps1 -Url "https://www.bilibili.com/video/BV1xx411c7xx"
#   .\video-talk.ps1 -File "D:\talk.mp4" -Language en
#   .\video-talk.ps1 -Url <link> -Model medium
#
# Environment overrides: VIDEO_TALK_PYTHON (has av/torch/transformers),
# VIDEO_TALK_DOWNLOAD_PYTHON (has yt-dlp), COMFYUI_HOME, DSH_HOME.

[CmdletBinding()]
param(
    [string]$Url = '',
    [string]$File = '',
    [int]$Page = 1,
    [ValidateSet('small', 'medium', 'large-v3-turbo')]
    [string]$Model = 'small',
    [string]$Language = 'auto',
    [ValidateSet('chunked', 'pipeline')]
    [string]$Mode = 'chunked',
    [string]$OutDir = '',
    [string]$AsrPython = '',
    [string]$DownloadPython = '',
    [string]$ModelDir = '',
    [string]$Mirror = '',
    [switch]$KeepWav,
    [switch]$ReuseAudio
)

$ErrorActionPreference = 'Stop'
$scriptDir = $PSScriptRoot
$started = Get-Date

function Write-Log([string]$Message) {
    [Console]::Error.WriteLine("[video-talk] $Message")
}

function Resolve-DshHome {
    $home_ = $env:DSH_HOME
    if ([string]::IsNullOrWhiteSpace($home_)) { $home_ = Join-Path $env:USERPROFILE '.dsh' }
    $home_ = $home_.Trim()
    if ($home_.StartsWith('~')) {
        $home_ = Join-Path $env:USERPROFILE $home_.Substring(1).TrimStart('\', '/')
    }
    return [System.IO.Path]::GetFullPath($home_)
}

function Test-PythonModule([string]$Python, [string]$Code) {
    & $Python -c $Code 2>$null | Out-Null
    return $LASTEXITCODE -eq 0
}

function Resolve-AsrPython([string]$Requested) {
    $candidates = New-Object System.Collections.Generic.List[string]
    foreach ($item in @($Requested, $env:VIDEO_TALK_PYTHON)) {
        if (-not [string]::IsNullOrWhiteSpace($item)) { $candidates.Add($item) }
    }
    $comfyHome = if ($env:COMFYUI_HOME) { $env:COMFYUI_HOME } else { 'D:\AI\ComfyUI' }
    $candidates.Add((Join-Path $comfyHome 'python_embeded\python.exe'))
    $candidates.Add('python')
    $candidates.Add('py')

    foreach ($candidate in $candidates) {
        if ([string]::IsNullOrWhiteSpace($candidate)) { continue }
        if ($candidate -ne 'python' -and $candidate -ne 'py' -and -not (Test-Path -LiteralPath $candidate)) { continue }
        if (Test-PythonModule $candidate 'import av, torch, transformers, numpy') {
            return $candidate
        }
    }
    throw @"
No Python with the ASR stack (av, torch, transformers, numpy) was found.
Tried: $($candidates -join ', ')
Point -AsrPython (or VIDEO_TALK_PYTHON) at one, e.g. ComfyUI's python_embeded\python.exe.
"@
}

function Resolve-DownloadPython([string]$Requested) {
    $candidates = @($Requested, $env:VIDEO_TALK_DOWNLOAD_PYTHON, 'python', 'py')
    foreach ($candidate in $candidates) {
        if ([string]::IsNullOrWhiteSpace($candidate)) { continue }
        if ($candidate -ne 'python' -and $candidate -ne 'py' -and -not (Test-Path -LiteralPath $candidate)) { continue }
        if (Test-PythonModule $candidate 'import yt_dlp') { return $candidate }
    }
    return ''
}

function Invoke-PythonStep([string]$Python, [string]$Script, [string[]]$Arguments, [string]$ResultPath, [string]$Stage) {
    if (Test-Path -LiteralPath $ResultPath) { Remove-Item -LiteralPath $ResultPath -Force }
    $env:PYTHONIOENCODING = 'utf-8'
    & $Python -X utf8 $Script @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Stage failed (python exit $LASTEXITCODE)" }
    if (-not (Test-Path -LiteralPath $ResultPath)) { throw "$Stage produced no result at $ResultPath" }
    return Get-Content -LiteralPath $ResultPath -Raw -Encoding UTF8 | ConvertFrom-Json
}

function Resolve-TempRoot {
    if (Test-Path -LiteralPath 'D:\AI\Tmp') { return 'D:\AI\Tmp' }
    return (Join-Path $env:TEMP 'video-talk')
}

function Get-Slug([string]$Text) {
    $slug = [regex]::Replace($Text, '[\\/:*?"<>|\s]+', '-').Trim('-')
    if ($slug.Length -gt 60) { $slug = $slug.Substring(0, 60).Trim('-') }
    if ([string]::IsNullOrWhiteSpace($slug)) { $slug = 'talk' }
    return $slug
}

$result = [ordered]@{
    ok       = $false
    stage    = 'start'
    error    = ''
    out_dir  = ''
    title    = ''
    owner    = ''
    duration = 0
    language = $Language
    model    = $Model
}

$script:outDir = ''

try {
    if ([string]::IsNullOrWhiteSpace($Url) -and [string]::IsNullOrWhiteSpace($File)) {
        throw 'Pass -Url or -File.'
    }

    $asrPythonPath = Resolve-AsrPython $AsrPython
    Write-Log "asr python: $asrPythonPath"

    $repos = @{
        'small'          = 'openai/whisper-small'
        'medium'         = 'openai/whisper-medium'
        'large-v3-turbo' = 'openai/whisper-large-v3-turbo'
    }
    $repo = $repos[$Model]
    $dshHome = Resolve-DshHome
    if ([string]::IsNullOrWhiteSpace($ModelDir)) {
        $ModelDir = Join-Path $dshHome ("data\video-talk-brief\models\" + ($repo -replace '/', '--'))
    }
    $result.model_dir = $ModelDir

    # ---- locate / fetch the model -----------------------------------------
    $result.stage = 'model'
    $weightPath = Join-Path $ModelDir 'model.safetensors'
    $binPath = Join-Path $ModelDir 'pytorch_model.bin'
    if (-not (Test-Path -LiteralPath $weightPath) -and -not (Test-Path -LiteralPath $binPath)) {
        New-Item -ItemType Directory -Force -Path $ModelDir | Out-Null
        Write-Log "model not cached: downloading $repo (~0.9-1.6 GB, one time)"
        $modelResult = Join-Path ([System.IO.Path]::GetTempPath()) ("video-talk-model-" + [guid]::NewGuid().ToString('N') + ".json")
        $modelArgs = @('--repo', $repo, '--dir', $ModelDir, '--result', $modelResult)
        if ($Mirror) { $modelArgs += @('--mirror', $Mirror) }
        Invoke-PythonStep $asrPythonPath (Join-Path $scriptDir 'fetch_model.py') $modelArgs $modelResult 'model download' | Out-Null
        Remove-Item -LiteralPath $modelResult -Force -ErrorAction SilentlyContinue
    } else {
        Write-Log "model cached: $ModelDir"
    }

    # ---- output directory --------------------------------------------------
    $tempRoot = Resolve-TempRoot
    $day = (Get-Date).ToString('yyyy-MM-dd')
    if ([string]::IsNullOrWhiteSpace($OutDir)) {
        if ($Url) {
            $m = [regex]::Match($Url, 'BV[0-9A-Za-z]{10}')
            $slug = if ($m.Success) { $m.Value } else { 'bili-' + (Get-Date).ToString('HHmmss') }
        } else {
            $slug = Get-Slug ([System.IO.Path]::GetFileNameWithoutExtension($File))
        }
        $OutDir = Join-Path (Join-Path $tempRoot $day) ("video-talk\" + $slug)
    }
    New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
    $result.out_dir = (Resolve-Path -LiteralPath $OutDir).Path

    # ---- obtain the audio --------------------------------------------------
    $result.stage = 'audio'
    $mediaPath = ''
    if ($File) {
        $resolvedFile = (Resolve-Path -LiteralPath $File).Path
        $mediaPath = $resolvedFile
        $result.title = [System.IO.Path]::GetFileNameWithoutExtension($resolvedFile)
        $result.source = 'file'
        $result.file = $resolvedFile
        Write-Log "local media: $resolvedFile"
    }
    elseif ($Url -match 'bilibili\.com|^BV[0-9A-Za-z]{10}$|^av\d+$|b23\.tv') {
        $existing = Join-Path $OutDir 'audio.m4a'
        if ($ReuseAudio -and (Test-Path -LiteralPath $existing)) {
            $mediaPath = $existing
            $metaPath = Join-Path $OutDir 'meta.json'
            if (Test-Path -LiteralPath $metaPath) {
                $meta = Get-Content -LiteralPath $metaPath -Raw -Encoding UTF8 | ConvertFrom-Json
                $result.source = 'bilibili'
                $result.title = $meta.title
                $result.owner = $meta.owner
                $result.duration = $meta.duration
                $result.pubdate = $meta.pubdate
                $result.bvid = $meta.bvid
                $result.page = $meta.page
                $result.desc = $meta.desc
            }
            Write-Log "reusing audio: $existing"
        } else {
            $metaPath = Join-Path $OutDir 'meta.json'
            $fetchArgs = @($Url, '--out', $OutDir, '--page', "$Page", '--result', $metaPath)
            $meta = Invoke-PythonStep $asrPythonPath (Join-Path $scriptDir 'fetch_bili.py') $fetchArgs $metaPath 'bilibili fetch'
            $mediaPath = $meta.audio
            $result.source = 'bilibili'
            $result.title = $meta.title
            $result.owner = $meta.owner
            $result.duration = $meta.duration
            $result.pubdate = $meta.pubdate
            $result.bvid = $meta.bvid
            $result.page = $meta.page
            $result.desc = $meta.desc
            $result.parts = $meta.parts
        }
    }
    else {
        $downloadPythonPath = Resolve-DownloadPython $DownloadPython
        if (-not $downloadPythonPath) {
            throw "Only Bilibili links are built in, and no Python with yt-dlp was found for $Url. Install yt-dlp or pass -File with an already downloaded media file."
        }
        Write-Log "downloading audio with yt-dlp ($downloadPythonPath)"
        $template = Join-Path $OutDir 'audio.%(ext)s'
        & $downloadPythonPath -X utf8 -m yt_dlp -f 'ba' --no-playlist -o $template $Url
        if ($LASTEXITCODE -ne 0) { throw "yt-dlp failed (exit $LASTEXITCODE)" }
        $mediaPath = (Get-ChildItem -LiteralPath $OutDir -Filter 'audio.*' |
            Where-Object { $_.Extension -notin '.json', '.txt', '.srt' } |
            Sort-Object Length -Descending | Select-Object -First 1).FullName
        if (-not $mediaPath) { throw "yt-dlp produced no audio file in $OutDir" }
        $result.source = 'yt-dlp'
        $result.title = $Url
        $result.audio = $mediaPath
    }

    if (-not (Test-Path -LiteralPath $mediaPath)) { throw "audio file missing: $mediaPath" }
    $result.audio = (Resolve-Path -LiteralPath $mediaPath).Path

    # ---- transcribe --------------------------------------------------------
    $result.stage = 'transcribe'
    $transcriptPrefix = Join-Path $OutDir 'transcript'
    $transcriptResult = Join-Path $OutDir 'transcript-result.json'
    $transcriptArgs = @(
        $mediaPath,
        '--model-dir', $ModelDir,
        '--out', $transcriptPrefix,
        '--result', $transcriptResult,
        '--language', $Language,
        '--mode', $Mode
    )
    if ($KeepWav) { $transcriptArgs += '--keep-wav' }
    $transcript = Invoke-PythonStep $asrPythonPath (Join-Path $scriptDir 'transcribe.py') $transcriptArgs $transcriptResult 'transcription'

    $result.ok = $true
    $result.stage = 'done'
    $result.transcript_txt = $transcript.txt
    $result.transcript_srt = $transcript.srt
    $result.segments_json = $transcript.segments_json
    $result.segments = $transcript.segments
    $result.characters = $transcript.characters
    $result.mode = $transcript.mode
    $result.noise_segments = $transcript.noise_segments
    $result.long_chunks = $transcript.long_chunks
    $result.duration = if ($transcript.duration) { $transcript.duration } else { $result.duration }
    $result.repeat_runs = $transcript.repeat_runs
    $result.device = $transcript.device
    $result.elapsed_seconds = [math]::Round(((Get-Date) - $started).TotalSeconds, 1)
}
catch {
    $result.ok = $false
    $result.error = $_.Exception.Message
    Write-Log "FAILED at $($result.stage): $($result.error)"
}

$result | ConvertTo-Json -Depth 6
if (-not $result.ok) { exit 1 }
