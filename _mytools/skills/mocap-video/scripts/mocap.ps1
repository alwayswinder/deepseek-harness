# Generate one motion-capture reference clip on the local ComfyUI.
#
# Wraps the WAN 2.2 TI2V-5B image-to-video graph: stage the start still, submit,
# poll until the prompt finishes, download the mp4, then measure whether the
# camera and the feet actually stayed put.
#
# ASCII only outside string literals: Windows PowerShell 5.1 reads a BOM-less
# file as ANSI.

[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$Action,

    [string]$StartImage = '',
    # 121 = 5.04s. Shorter clips truncate multi-part actions: the model plays
    # the raise but never reaches the hold-then-lower tail.
    [int]$Frames = 121,
    [int]$Width = 832,
    [int]$Height = 1216,
    [int]$Steps = 20,
    [double]$Cfg = 5,
    [int]$Seed = 0,
    [string]$OutDir = 'D:\AI\work\comfyui\mocap',
    [string]$ComfyHome = '',
    [int]$Port = 8188,
    [int]$TimeoutMin = 90,
    [switch]$SkipVerify,
    # Plain VAEDecode is cleaner but can stall for 20+ minutes at this size;
    # tiled decode is ~2 minutes and leaves a faint per-frame brightness seam.
    [switch]$PlainDecode
)

$ErrorActionPreference = 'Stop'
$SkillRoot = Split-Path -Parent $PSScriptRoot
$Base = "http://127.0.0.1:$Port"

if ([string]::IsNullOrWhiteSpace($ComfyHome)) {
    if ($env:COMFYUI_HOME) { $ComfyHome = $env:COMFYUI_HOME } else { $ComfyHome = 'D:\AI\ComfyUI' }
}
$ComfyHome = $ComfyHome.TrimEnd('\')
$ComfyApp = Join-Path $ComfyHome 'ComfyUI'
$PyExe = Join-Path $ComfyHome 'python_embeded\python.exe'
if (-not (Test-Path -LiteralPath $ComfyApp)) { throw "ComfyUI not found at '$ComfyHome'" }

function Test-Server {
    try {
        Invoke-RestMethod -Uri "$Base/system_stats" -TimeoutSec 4 | Out-Null
        return $true
    } catch { return $false }
}

if (-not (Test-Server)) {
    Write-Host '[mocap] ComfyUI is not answering; starting it'
    Start-Process -FilePath $PyExe `
        -ArgumentList (Join-Path $ComfyApp 'main.py'), '--windows-standalone-build', '--port', "$Port" `
        -WorkingDirectory $ComfyApp -WindowStyle Minimized | Out-Null
    $up = $false
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Seconds 2
        if (Test-Server) { $up = $true; break }
    }
    if (-not $up) { throw 'ComfyUI did not come up within 120s' }
}

# --- start still -----------------------------------------------------------
$inputDir = Join-Path $ComfyApp 'input'
New-Item -ItemType Directory -Force -Path $inputDir | Out-Null

if ([string]::IsNullOrWhiteSpace($StartImage)) {
    $StartImage = Join-Path $SkillRoot 'assets\mocap_start_default.png'
    if (-not (Test-Path -LiteralPath $StartImage)) {
        throw "default start image missing: $StartImage"
    }
}

if (Test-Path -LiteralPath $StartImage -PathType Leaf) {
    $stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
    $leaf = "mocap_start_$stamp.png"
    $target = Join-Path $inputDir $leaf
    $ext = [System.IO.Path]::GetExtension($StartImage)
    if ($ext -notin @('.png', '.jpg', '.jpeg', '.webp')) {
        throw "unsupported start image type: $ext"
    }
    Copy-Item -LiteralPath $StartImage -Destination $target -Force
    if ($ext -ne '.png') {
        # ComfyUI's LoadImage resolves by exact filename, so keep the real extension.
        $leaf = "mocap_start_$stamp$ext"
        Move-Item -LiteralPath $target -Destination (Join-Path $inputDir $leaf) -Force
        $target = Join-Path $inputDir $leaf
    }
} else {
    $leaf = $StartImage
    $target = Join-Path $inputDir $leaf
    if (-not (Test-Path -LiteralPath $target)) {
        throw "start image '$StartImage' is neither a local file nor a file in $inputDir"
    }
}

# --- prompt ----------------------------------------------------------------
$action = $Action.Trim().TrimEnd('.')
$positive = @(
    'Static locked-off camera.',
    'A woman stands still facing the camera in a plain grey studio.',
    "She $action.",
    'Her feet, legs, hips and the camera never move.',
    'Even soft lighting, sharp focus throughout.'
) -join ' '

$negative = @(
    'camera movement, camera shake, pan, tilt, zoom, dolly, crop, feet out of frame',
    'walking, stepping, turning, body sway, multiple people, text, watermark, subtitles',
    'motion blur, deformed hands, extra fingers, missing fingers, fused fingers',
    'warped arm, flickering, warped feet'
) -join ', '

if ($Seed -le 0) { $Seed = Get-Random -Minimum 1 -Maximum 2000000000 }

# --- graph -----------------------------------------------------------------
$graph = [ordered]@{
    '1'  = @{ class_type = 'LoadImage'; inputs = @{ image = $leaf } }
    '3'  = @{ class_type = 'KSampler'; inputs = [ordered]@{
            seed = $Seed; steps = $Steps; cfg = $Cfg
            sampler_name = 'uni_pc'; scheduler = 'simple'; denoise = 1.0
            model = @('48', 0); positive = @('6', 0); negative = @('7', 0); latent_image = @('55', 0) } }
    '6'  = @{ class_type = 'CLIPTextEncode'; inputs = @{ text = $positive; clip = @('38', 0) } }
    '7'  = @{ class_type = 'CLIPTextEncode'; inputs = @{ text = $negative; clip = @('38', 0) } }
    # Tiled decode keeps the 832x1216 latent inside 12GB; a plain VAEDecode can
    # sit on this size for 20+ minutes without finishing.
    '8'  = $(if ($PlainDecode) {
            @{ class_type = 'VAEDecode'; inputs = @{ samples = @('3', 0); vae = @('39', 0) } }
        } else {
            @{ class_type = 'VAEDecodeTiled'; inputs = [ordered]@{
                    samples = @('3', 0); vae = @('39', 0)
                    tile_size = 256; overlap = 64; temporal_size = 32; temporal_overlap = 8 } }
        })
    '37' = @{ class_type = 'UNETLoader'; inputs = @{ unet_name = 'wan2.2_ti2v_5B_fp16.safetensors'; weight_dtype = 'default' } }
    '38' = @{ class_type = 'CLIPLoader'; inputs = @{ clip_name = 'umt5_xxl_fp8_e4m3fn_scaled.safetensors'; type = 'wan'; device = 'default' } }
    '39' = @{ class_type = 'VAELoader'; inputs = @{ vae_name = 'wan2.2_vae.safetensors' } }
    '48' = @{ class_type = 'ModelSamplingSD3'; inputs = @{ shift = 8; model = @('37', 0) } }
    '55' = @{ class_type = 'Wan22ImageToVideoLatent'; inputs = [ordered]@{
            width = $Width; height = $Height; length = $Frames; batch_size = 1
            vae = @('39', 0); start_image = @('1', 0) } }
    '57' = @{ class_type = 'CreateVideo'; inputs = @{ fps = 24; images = @('8', 0) } }
    '58' = @{ class_type = 'SaveVideo'; inputs = @{ filename_prefix = 'video/mocap_gen'; format = 'mp4'; 'format.codec' = 'auto'; video = @('57', 0) } }
}

$payload = @{ prompt = $graph; client_id = "mocap-$([guid]::NewGuid().ToString('N').Substring(0,8))" } | ConvertTo-Json -Depth 24 -Compress
$bytes = [System.Text.Encoding]::UTF8.GetBytes($payload)

# Drop whatever the previous run still holds so this one starts from a clean pool.
try {
    Invoke-RestMethod -Uri "$Base/free" -Method Post -ContentType 'application/json' `
        -Body '{"unload_models":true,"free_memory":true}' -TimeoutSec 30 | Out-Null
} catch { }

$started = Get-Date
try {
    $resp = Invoke-RestMethod -Uri "$Base/prompt" -Method Post -Body $bytes -ContentType 'application/json; charset=utf-8' -TimeoutSec 60
} catch {
    $detail = $_.ErrorDetails.Message
    throw "submit failed: $($_.Exception.Message) $detail"
}
$promptId = $resp.prompt_id
Write-Host "[mocap] queued $promptId (${Width}x${Height}, $Frames frames, $Steps steps)"

# --- wait ------------------------------------------------------------------
$deadline = $started.AddMinutes($TimeoutMin)
$history = $null
while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 10
    try {
        $h = Invoke-RestMethod -Uri "$Base/history/$promptId" -TimeoutSec 15
        if ($h.PSObject.Properties.Name -contains $promptId) { $history = $h.$promptId; break }
    } catch { }
}
if ($null -eq $history) {
    try { Invoke-RestMethod -Uri "$Base/interrupt" -Method Post -TimeoutSec 10 | Out-Null } catch { }
    throw "timed out after $TimeoutMin min (prompt $promptId); check the ComfyUI log"
}

$status = $history.status
if ($status -and $status.status_str -eq 'error') {
    throw "generation failed: $($status.messages | ConvertTo-Json -Depth 8 -Compress)"
}

$elapsedSec = [math]::Round(((Get-Date) - $started).TotalSeconds, 1)

# --- download --------------------------------------------------------------
$media = $null
if ($history.outputs) {
    foreach ($nodeId in $history.outputs.PSObject.Properties.Name) {
        $node = $history.outputs.$nodeId
        if ($node.images) {
            foreach ($img in $node.images) { if ($img.filename -match '\.(mp4|webm|mov)$') { $media = $img; break } }
        }
        if ($media) { break }
    }
}
if ($null -eq $media) { throw "no video output recorded for prompt $promptId" }

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$videoPath = Join-Path $OutDir $media.filename
$q = "filename=$([uri]::EscapeDataString($media.filename))&subfolder=$([uri]::EscapeDataString($media.subfolder))&type=$($media.type)"
Invoke-WebRequest -Uri "$Base/view?$q" -OutFile $videoPath -TimeoutSec 300 | Out-Null

# --- verify ----------------------------------------------------------------
$sheetPath = [System.IO.Path]::ChangeExtension($videoPath, $null).TrimEnd('.') + '_sheet.png'
$verifyText = ''
if (-not $SkipVerify -and (Test-Path -LiteralPath $PyExe)) {
    $verifier = Join-Path $PSScriptRoot 'verify_mocap.py'
    if (Test-Path -LiteralPath $verifier) {
        $verifyText = (& $PyExe $verifier $videoPath $sheetPath 2>&1) -join "`n"
    }
}

[ordered]@{
    ok        = $true
    video     = $videoPath
    sheet     = $(if (Test-Path -LiteralPath $sheetPath) { $sheetPath } else { $null })
    elapsed   = $elapsedSec
    prompt_id = $promptId
    size      = "${Width}x${Height}"
    frames    = $Frames
    seed      = $Seed
    action    = $action
    verify    = $verifyText
} | ConvertTo-Json -Depth 6
