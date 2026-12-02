<#
.SYNOPSIS
Generate images through a local ComfyUI server (txt2img or img2img).

.DESCRIPTION
Submits an API-format workflow to ComfyUI's /prompt endpoint, waits for the job
to finish, then copies the output images to OutDir and prints a JSON result.

The default workflow includes a high-resolution fix pass: the first latent is
upscaled 1.5x and re-sampled at low denoise for finer detail. Pass -NoHires for
the old single-pass behavior. -Upscale adds a final ESRGAN-style 2x pass.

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

    # Preset name (realistic | anime | illustrious | juggernaut) or an exact checkpoint filename.
    [string]$Model = 'illustrious',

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

    # High-resolution fix: re-sample an upscaled latent. On by default.
    [switch]$NoHires,
    [double]$HiresScale = 1.5,
    [double]$HiresDenoise = 0.38,

    # Face/detail repair through Impact Pack's FaceDetailer (needs face_yolov8m.onnx).
    [switch]$FaceFix,
    [double]$FaceDenoise = 0.4,
    [double]$FaceGuideSize = 512,

    # LoRA from ComfyUI/models/loras: bare filename or an absolute path to copy there.
    [string]$Lora = '',
    [double]$LoraStrength = 0.8,

    # Final upscale with an ESRGAN-style model; output is 2x the base size.
    [switch]$Upscale,
    [string]$UpscaleModel = '4x-UltraSharp.pth',

    # Defaults to <TMP>\<yyyy-MM-dd>\comfy-out.
    [string]$OutDir = '',

    # ComfyUI portable root. Defaults to $env:COMFYUI_HOME, then D:\AI\ComfyUI.
    [string]$ComfyHome = '',

    [int]$Port = 8188,
    [switch]$NoStart,
    [int]$TimeoutSec = 900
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
    realistic   = @{
        Ckpt     = 'realistic_vision_v6_fp16.safetensors'
        Width    = 512
        Height   = 768
        Steps    = 28
        Cfg      = 6.5
        Sampler  = 'dpmpp_2m'
        Sched    = 'karras'
        Family   = 'sd15'
        Negative = 'blurry, low quality, watermark, text, deformed, extra fingers, bad anatomy, extra limbs, fused fingers, mutated hands'
    }
    anime       = @{
        Ckpt     = 'animagine_xl_4.safetensors'
        Width    = 832
        Height   = 1216
        Steps    = 28
        Cfg      = 5.5
        Sampler  = 'dpmpp_2m'
        Sched    = 'karras'
        Family   = 'sdxl'
        Negative = 'lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, signature, watermark, username, blurry'
    }
    illustrious = @{
        Ckpt     = 'waiIllustriousSDXL_v170.safetensors'
        Width    = 832
        Height   = 1216
        Steps    = 24
        Cfg      = 5.0
        Sampler  = 'dpmpp_2m'
        Sched    = 'karras'
        Family   = 'sdxl'
        Negative = 'bad quality, worst quality, low quality, lowres, bad anatomy, bad hands, text, watermark, signature, username, blurry, jpeg artifacts'
    }
    juggernaut  = @{
        Ckpt     = 'Juggernaut-XL_v9_RunDiffusionPhoto_v2.safetensors'
        Width    = 1024
        Height   = 1024
        Steps    = 32
        Cfg      = 6.0
        Sampler  = 'dpmpp_2m'
        Sched    = 'karras'
        Family   = 'sdxl'
        Negative = 'blurry, low quality, watermark, text, deformed, extra fingers, bad anatomy, extra limbs'
    }
}

if ($presets.ContainsKey($Model)) {
    $p = $presets[$Model]
    $ckpt = $p.Ckpt
} else {
    $ckpt = $Model
    # Unknown checkpoint: assume SDXL sizing, the safer choice for modern models.
    $p = $presets['anime'].Clone()
    $p.Ckpt = $ckpt
}

if ($Width -le 0) { $Width = $p.Width }
if ($Height -le 0) { $Height = $p.Height }
if ($Steps -le 0) { $Steps = $p.Steps }
if ($Cfg -le 0) { $Cfg = $p.Cfg }
if ([string]::IsNullOrWhiteSpace($Negative)) { $Negative = $p.Negative }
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
$sampler = $p.Sampler
$sched = $p.Sched

$workflow = @{
    '4' = @{ class_type = 'CheckpointLoaderSimple'; inputs = @{ ckpt_name = $ckpt } }
    '6' = @{ class_type = 'CLIPTextEncode'; inputs = @{ text = $Prompt; clip = @('4', 1) } }
    '7' = @{ class_type = 'CLIPTextEncode'; inputs = @{ text = $Negative; clip = @('4', 1) } }
    '3' = @{ class_type = 'KSampler'; inputs = @{
            seed         = $Seed
            steps        = $Steps
            cfg          = $Cfg
            sampler_name = $sampler
            scheduler    = $sched
            denoise      = 1.0
            model        = @('4', 0)
            positive     = @('6', 0)
            negative     = @('7', 0)
            latent_image = $null
        }
    }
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

$lastNode = '3'

# High-resolution fix: decode, upscale in pixel space, re-encode, re-sample.
# Latent-space upscaling leaves stripe artifacts on SDXL, so this goes through VAE.
if (-not $NoHires) {
    $hiresSeed = ($Seed + 1) % 2147483647
    $hiresSteps = [Math]::Max(12, [int][Math]::Round($Steps * 0.6))
    $workflow['17'] = @{ class_type = 'VAEDecode'; inputs = @{ samples = @($lastNode, 0); vae = @('4', 2) } }
    $workflow['18'] = @{ class_type = 'ImageScale'; inputs = @{
            image          = @('17', 0)
            upscale_method = 'lanczos'
            width          = [int]($Width * $HiresScale)
            height         = [int]($Height * $HiresScale)
            crop           = 'disabled'
        }
    }
    $workflow['19'] = @{ class_type = 'VAEEncode'; inputs = @{ pixels = @('18', 0); vae = @('4', 2) } }
    $workflow['22'] = @{ class_type = 'KSampler'; inputs = @{
            seed         = $hiresSeed
            steps        = $hiresSteps
            cfg          = $Cfg
            sampler_name = $sampler
            scheduler    = $sched
            denoise      = $HiresDenoise
            model        = @('4', 0)
            positive     = @('6', 0)
            negative     = @('7', 0)
            latent_image = @('19', 0)
        }
    }
    $lastNode = '22'
}

$workflow['23'] = @{ class_type = 'VAEDecode'; inputs = @{ samples = @($lastNode, 0); vae = @('4', 2) } }
$imageNode = '23'

# Face repair: detect faces with an ONNX YOLO model, crop, re-sample, paste back.
if ($FaceFix) {
    $onnxDir = Join-Path $ComfyHome 'ComfyUI\models\onnx'
    if (-not (Test-Path -LiteralPath (Join-Path $onnxDir 'face_yolov8m.onnx'))) {
        throw "Face detector 'face_yolov8m.onnx' not found in $onnxDir. Export one with ultralytics or see SKILL.md."
    }
    $workflow['20'] = @{ class_type = 'ONNXDetectorProvider'; inputs = @{ model_name = 'face_yolov8m.onnx' } }
    $workflow['21'] = @{ class_type = 'FaceDetailer'; inputs = @{
            image                      = @($imageNode, 0)
            model                      = @('4', 0)
            clip                       = @('4', 1)
            vae                        = @('4', 2)
            guide_size                 = $FaceGuideSize
            guide_size_for             = $true
            max_size                   = 1024
            seed                       = $Seed
            steps                      = [Math]::Max(16, [int][Math]::Round($Steps * 0.7))
            cfg                        = $Cfg
            sampler_name               = $sampler
            scheduler                  = $sched
            positive                   = @('6', 0)
            negative                   = @('7', 0)
            denoise                    = $FaceDenoise
            feather                    = 5
            noise_mask                 = $true
            force_inpaint              = $false
            bbox_threshold             = 0.5
            bbox_dilation              = 10
            bbox_crop_factor           = 3.0
            sam_detection_hint         = 'center-1'
            sam_dilation               = 0
            sam_threshold              = 0.93
            sam_bbox_expansion         = 0
            sam_mask_hint_threshold    = 0.7
            sam_mask_hint_use_negative = 'False'
            drop_size                  = 10
            bbox_detector              = @('20', 0)
            wildcard                   = ''
            cycle                      = 1
        }
    }
    $imageNode = '21'
}

$outW = if (-not $NoHires) { [int]($Width * $HiresScale) } else { $Width }
$outH = if (-not $NoHires) { [int]($Height * $HiresScale) } else { $Height }

if ($Upscale) {
    $upscaleDir = Join-Path $ComfyHome 'ComfyUI\models\upscale_models'
    if (-not (Test-Path -LiteralPath (Join-Path $upscaleDir $UpscaleModel))) {
        throw "Upscale model '$UpscaleModel' not found in $upscaleDir. Download one into that folder first."
    }
    $targetW = $Width * 2
    $targetH = $Height * 2
    # Ids 15-17 must stay clear of the hires nodes above (17 is its VAEDecode);
    # reusing them would rewire the hires upscale into a cycle.
    $workflow['24'] = @{ class_type = 'UpscaleModelLoader'; inputs = @{ model_name = $UpscaleModel } }
    $workflow['25'] = @{ class_type = 'ImageUpscaleWithModel'; inputs = @{
            upscale_model = @('24', 0)
            image         = @($imageNode, 0)
        }
    }
    $workflow['26'] = @{ class_type = 'ImageScale'; inputs = @{
            image          = @('25', 0)
            upscale_method = 'lanczos'
            width          = $targetW
            height         = $targetH
            crop           = 'disabled'
        }
    }
    $imageNode = '26'
    $outW = $targetW
    $outH = $targetH
}

$workflow['9'] = @{ class_type = 'SaveImage'; inputs = @{ filename_prefix = 'dsh_comfy'; images = @($imageNode, 0) } }

# Optional LoRA: insert a LoraLoader between the checkpoint and everything else.
if (-not [string]::IsNullOrWhiteSpace($Lora)) {
    $loraDir = Join-Path $ComfyHome 'ComfyUI\models\loras'
    $loraName = $Lora
    if ([System.IO.Path]::IsPathRooted($Lora)) {
        if (-not (Test-Path -LiteralPath $Lora)) { throw "lora not found: $Lora" }
        $loraName = Split-Path -Leaf $Lora
        Copy-Item -LiteralPath $Lora -Destination (Join-Path $loraDir $loraName) -Force
    } elseif (-not (Test-Path -LiteralPath (Join-Path $loraDir $Lora))) {
        throw "lora '$Lora' is not in $loraDir and is not an absolute path."
    }
    $workflow['30'] = @{ class_type = 'LoraLoader'; inputs = @{
            model          = @('4', 0)
            clip           = @('4', 1)
            lora_name      = $loraName
            strength_model = $LoraStrength
            strength_clip  = $LoraStrength
        }
    }
    foreach ($id in @('3', '6', '7', '21', '22')) {
        if ($workflow.ContainsKey($id)) {
            if ($workflow[$id].inputs.ContainsKey('model')) { $workflow[$id].inputs['model'] = @('30', 0) }
            if ($workflow[$id].inputs.ContainsKey('clip')) { $workflow[$id].inputs['clip'] = @('30', 1) }
        }
    }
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
    size     = "${outW}x${outH}"
    steps    = $Steps
    cfg      = $Cfg
    hires    = (-not $NoHires)
    upscale  = [bool]$Upscale
    faceFix  = [bool]$FaceFix
    seed     = $Seed
    promptId = $promptId
    launched = $startedHere
} | ConvertTo-Json -Depth 5 -Compress
