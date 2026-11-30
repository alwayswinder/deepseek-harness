<#
.SYNOPSIS
Generate images through a local ComfyUI server (txt2img or img2img).

.DESCRIPTION
Submits an API-format workflow to ComfyUI's /prompt endpoint, waits for the job
to finish, then copies the output images to OutDir and prints a JSON result.

The script starts ComfyUI itself when the server is not answering, so a caller
only needs to supply a prompt. Server startup is skipped with -NoStart.

.EXAMPLE
& .\comfy.ps1 -Prompt "1girl, twin braids, cel shading, sunny plaza" -Model anime

.EXAMPLE
& .\comfy.ps1 -Prompt "cinematic portrait, window light" -Model realistic -Width 768 -Height 768

.EXAMPLE
& .\comfy.ps1 -Prompt "same character, different pose" -Mode img2img -RefImage char_ref.png -Denoise 0.55
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$Prompt,

    [string]$Negative = '',

    # Preset name (realistic | anime) or an exact checkpoint filename.
    [string]$Model = 'anime',

    [ValidateSet('txt2img', 'img2img')]
    [string]$Mode = 'txt2img',

    # 0 means "use the preset default for the chosen model".
    [int]$Width = 0,
    [int]$Height = 0,
    [int]$Steps = 0,
    [double]$Cfg = 0,

    # -1 means random seed.
    [int]$Seed = -1,

    # img2img only: filename inside ComfyUI/input, or an absolute path to copy there.
    [string]$RefImage = '',
    [double]$Denoise = 0.6,

    # Defaults to <TMP>\<yyyy-MM-dd>\comfy-out.
    [string]$OutDir = '',

    # ComfyUI portable root. Defaults to $env:COMFYUI_HOME, then D:\AI\ComfyUI.
    [string]$ComfyHome = '',

    [int]$Port = 8188,
    [switch]$NoStart,
    [int]$TimeoutSec = 600
)

$ErrorActionPreference = 'Stop'
$Server = "http://127.0.0.1:$Port"

# ---- locate the ComfyUI install -------------------------------------------
if ([string]::IsNullOrWhiteSpace($ComfyHome)) {
    if ($env:COMFYUI_HOME) { $ComfyHome = $env:COMFYUI_HOME } else { $ComfyHome = 'D:\AI\ComfyUI' }
}
if (-not (Test-Path -LiteralPath $ComfyHome)) {
    throw "ComfyUI not found at '$ComfyHome'. Set -ComfyHome or COMFYUI_HOME."
}
$inputDir = Join-Path $ComfyHome 'ComfyUI\input'
$outputDir = Join-Path $ComfyHome 'ComfyUI\output'

# ---- model presets ---------------------------------------------------------
$presets = @{
    realistic = @{
        Ckpt    = 'realistic_vision_v6_fp16.safetensors'
        Width   = 512
        Height  = 768
        Steps   = 28
        Cfg     = 6.5
        Sampler = 'dpmpp_2m'
        Sched   = 'karras'
        Family  = 'sd15'
    }
    anime     = @{
        Ckpt    = 'animagine_xl_4.safetensors'
        Width   = 832
        Height  = 1216
        Steps   = 28
        Cfg     = 5.0
        Sampler = 'euler_ancestral'
        Sched   = 'normal'
        Family  = 'sdxl'
    }
}

if ($presets.ContainsKey($Model)) {
    $p = $presets[$Model]
    $ckpt = $p.Ckpt
} else {
    $ckpt = $Model
    # Unknown checkpoint: assume SDXL sizing, the safer choice for modern models.
    $p = $presets['anime']
    $p.Ckpt = $ckpt
}

if ($Width -le 0) { $Width = $p.Width }
if ($Height -le 0) { $Height = $p.Height }
if ($Steps -le 0) { $Steps = $p.Steps }
if ($Cfg -le 0) { $Cfg = $p.Cfg }
if ($Seed -lt 0) { $Seed = Get-Random -Minimum 0 -Maximum 2147483647 }

$available = Get-ChildItem -LiteralPath (Join-Path $ComfyHome 'ComfyUI\models\checkpoints') -Filter '*.safetensors' -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty Name
if ($available -and ($available -notcontains $ckpt)) {
    throw "Checkpoint '$ckpt' not found. Available: $($available -join ', ')"
}

# ---- make sure the server is up -------------------------------------------
function Test-ComfyAlive {
    try {
        $null = Invoke-RestMethod -Uri "$Server/system_stats" -TimeoutSec 5
        return $true
    } catch {
        return $false
    }
}

$startedHere = $false
if (-not (Test-ComfyAlive)) {
    if ($NoStart) { throw "ComfyUI is not running on port $Port and -NoStart was given." }
    $py = Join-Path $ComfyHome 'python_embeded\python.exe'
    $main = Join-Path $ComfyHome 'ComfyUI\main.py'
    if (-not (Test-Path $py)) { throw "embedded python not found: $py" }
    Start-Process -FilePath $py -ArgumentList @('-s', $main, '--windows-standalone-build', '--port', "$Port") `
        -WorkingDirectory $ComfyHome -WindowStyle Hidden
    $startedHere = $true
    $deadline = (Get-Date).AddSeconds(180)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Seconds 2
        if (Test-ComfyAlive) { break }
    }
    if (-not (Test-ComfyAlive)) { throw "ComfyUI did not answer on port $Port within 180s after launch." }
}

# ---- build the workflow ----------------------------------------------------
$workflow = @{
    '4' = @{ class_type = 'CheckpointLoaderSimple'; inputs = @{ ckpt_name = $ckpt } }
    '6' = @{ class_type = 'CLIPTextEncode'; inputs = @{ text = $Prompt; clip = @('4', 1) } }
    '7' = @{ class_type = 'CLIPTextEncode'; inputs = @{ text = $Negative; clip = @('4', 1) } }
    '3' = @{ class_type = 'KSampler'; inputs = @{
            seed         = $Seed
            steps        = $Steps
            cfg          = $Cfg
            sampler_name = $p.Sampler
            scheduler    = $p.Sched
            denoise      = 1.0
            model        = @('4', 0)
            positive     = @('6', 0)
            negative     = @('7', 0)
            latent_image = $null
        }
    }
    '8' = @{ class_type = 'VAEDecode'; inputs = @{ samples = @('3', 0); vae = @('4', 2) } }
    '9' = @{ class_type = 'SaveImage'; inputs = @{ filename_prefix = 'dsh_comfy'; images = @('8', 0) } }
}

if ($Mode -eq 'txt2img') {
    $workflow['5'] = @{ class_type = 'EmptyLatentImage'; inputs = @{ width = $Width; height = $Height; batch_size = 1 } }
    $workflow['3'].inputs.latent_image = @('5', 0)
} else {
    if ([string]::IsNullOrWhiteSpace($RefImage)) { throw '-RefImage is required for img2img.' }
    $refName = $RefImage
    if ([System.IO.Path]::IsPathRooted($RefImage)) {
        if (-not (Test-Path -LiteralPath $RefImage)) { throw "reference image not found: $RefImage" }
        $refName = Split-Path -Leaf $RefImage
        Copy-Item -LiteralPath $RefImage -Destination (Join-Path $inputDir $refName) -Force
    } elseif (-not (Test-Path -LiteralPath (Join-Path $inputDir $RefImage))) {
        throw "reference image '$RefImage' is not in $inputDir and is not an absolute path."
    }
    $workflow['10'] = @{ class_type = 'LoadImage'; inputs = @{ image = $refName } }
    $workflow['11'] = @{ class_type = 'ImageScale'; inputs = @{
            image          = @('10', 0)
            upscale_method = 'lanczos'
            width          = $Width
            height         = $Height
            crop           = 'center'
        }
    }
    $workflow['12'] = @{ class_type = 'VAEEncode'; inputs = @{ pixels = @('11', 0); vae = @('4', 2) } }
    $workflow['3'].inputs.latent_image = @('12', 0)
    $workflow['3'].inputs.denoise = $Denoise
}

$body = @{ prompt = $workflow; client_id = [guid]::NewGuid().ToString() } | ConvertTo-Json -Depth 12 -Compress

# ---- submit and wait -------------------------------------------------------
$sw = [System.Diagnostics.Stopwatch]::StartNew()
# Windows PowerShell 5.1 sends a string body as ISO-8859-1 and mangles non-ASCII prompts.
$bodyBytes = [System.Text.Encoding]::UTF8.GetBytes($body)
$resp = Invoke-RestMethod -Uri "$Server/prompt" -Method Post -Body $bodyBytes -ContentType 'application/json; charset=utf-8' -TimeoutSec 120
$promptId = $resp.prompt_id

$entry = $null
$deadline = (Get-Date).AddSeconds($TimeoutSec)
while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 1
    $hist = Invoke-RestMethod -Uri "$Server/history/$promptId" -TimeoutSec 30
    $entry = $hist.$promptId
    if ($entry) { break }
}
$sw.Stop()

if (-not $entry) { throw "timed out after ${TimeoutSec}s waiting for prompt $promptId" }
if ($entry.status.status_str -ne 'success') {
    $detail = ($entry.status.messages | ConvertTo-Json -Depth 6 -Compress)
    throw "generation failed ($($entry.status.status_str)): $detail"
}

# ---- collect outputs -------------------------------------------------------
if ([string]::IsNullOrWhiteSpace($OutDir)) {
    $OutDir = Join-Path (Join-Path 'D:\AI\Tmp' (Get-Date -Format 'yyyy-MM-dd')) 'comfy-out'
}
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$saved = @()
foreach ($nodeId in $entry.outputs.PSObject.Properties.Name) {
    foreach ($img in $entry.outputs.$nodeId.images) {
        $src = if ([string]::IsNullOrEmpty($img.subfolder)) {
            Join-Path $outputDir $img.filename
        } else {
            Join-Path (Join-Path $outputDir $img.subfolder) $img.filename
        }
        $dst = Join-Path $OutDir $img.filename
        Copy-Item -LiteralPath $src -Destination $dst -Force
        $saved += $dst
    }
}

[pscustomobject]@{
    ok       = $true
    images   = $saved
    elapsed  = [math]::Round($sw.Elapsed.TotalSeconds, 1)
    model    = $ckpt
    mode     = $Mode
    size     = "${Width}x${Height}"
    steps    = $Steps
    cfg      = $Cfg
    seed     = $Seed
    promptId = $promptId
    launched = $startedHere
} | ConvertTo-Json -Depth 5 -Compress
