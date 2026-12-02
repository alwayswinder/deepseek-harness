---
name: comfyui-image
description: 用本机 ComfyUI 生成图片——写实照片、二次元/赛璐璐插画、角色设计原画、概念图、贴图与参考图。用户说「画一张」「生成图」「出个概念图」「做张插图」「把这个角色画成原画」「来几张参考图」时使用。也用于把已有图片重绘成另一种风格（img2img）。
---

# 本地 ComfyUI 生图

一台 RTX 3060 12GB 上跑着 ComfyUI 0.46.0（便携版，`D:\AI\ComfyUI`）。所有出图都走它的 HTTP API，不用点界面。

## 一句话调用

`SKILL_ROOT` 是加载技能时给出的 base directory（本文件所在目录），脚本在它下面：

```powershell
$comfy = Join-Path $SKILL_ROOT 'scripts\comfy.ps1'
& $comfy -Prompt "1girl, twin braids, yellow cardigan, cel shading, sunny plaza"
```

返回 JSON：`ok`、`images`（绝对路径数组）、`elapsed`、`seed` 等。脚本会自己检查服务、没启动就拉起来（约 60 秒，含首次模型加载），所以调用方不用先探测端口。每次 shell 调用是独立进程，定位和调用要放在同一次调用里。

默认模型是 `illustrious`（WAI v17），默认带**高清修复**（hires fix）：先按首轮尺寸出图，再像素放大、用 0.38 denoise 二次采样。放大走 VAE 解码 → lanczos 放大 → 编码，不用 latent 放大——后者在 SDXL 上会出竖条纹伪影。`-NoHires` 回到单遍出图。

## 模型

| `-Model` | 实际 checkpoint | 架构 | 适合 | 默认尺寸 |
| --- | --- | --- | --- | --- |
| `illustrious`（默认） | waiIllustriousSDXL v17.0 | SDXL | 二次元首选：tag 理解、手部、构图、线条都强于 Animagine | 832×1216 |
| `anime` | Animagine XL 4.0 | SDXL | 二次元备用；画风偏亮偏糊，只在不满意 WAI 时试 | 832×1216 |
| `juggernaut` | Juggernaut XL v9 | SDXL | 写实首选：1024 起步，皮肤、景深、光影 | 1024×1024 |
| `realistic` | Realistic Vision V6.0 fp16 | SD1.5 | 旧写实基线，分辨率天花板低，非必要不用 | 512×768 |

也可以直接传 checkpoint 文件名（`-Model xxx.safetensors`），此时按 SDXL 的默认参数处理。脚本会先校验文件存在，不存在就报错并列出可用的。

**别用写实模型画二次元**：它会把人画成真人。**也别用动漫模型画写实照片**：会出塑料感。`illustrious` 吃质量 tag（`masterpiece, best quality, amazing quality`），`juggernaut` 吃自然语言描述的摄影词。

## 高清修复与放大

| 需求 | 参数 |
| --- | --- |
| 默认（推荐） | 不传，hires 自动开，1.5x / denoise 0.38 |
| 更快、只要首轮 | `-NoHires` |
| 12GB 显存卡住/极慢 | `-HiresScale 1.25`（1.5x 在 832×1216 上实测卡过十分钟，降到 1.25 就正常） |
| 更细但要慢一点 | `-HiresScale 1.75 -HiresDenoise 0.35` |
| 最终再放大到 2x | `-Upscale`（用 `4x-UltraSharp.pth`，只保留 2x 输出） |
| 换个放大模型 | `-UpscaleModel <文件名>`（放 `models/upscale_models`） |

关掉 hires 时输出尺寸就是 `-Width`/`-Height`；开启时是它们的 1.5 倍；再加 `-Upscale` 是 2 倍。

## 提示词

模型吃 Danbooru 风格的 tag 加自然语言，逗号分隔，不用长句。

**二次元 / 赛璐璐**（`-Model anime` 或 `-Model illustrious`）：

```
masterpiece, best quality, very aesthetic, anime screencap, cel shading, flat color,
clean lineart, vivid colors, 1girl, <角色特征>, <动作>, <场景>, detailed background
```

- `cel shading` + `flat color` 是赛璐璐的核心，缺了会滑向厚涂
- 负向必须压 `painterly, soft shading, gradient shading, realistic, 3d, cg, render, plastic, lowpoly, doll`
- 想要吉卜力/新海诚那种氛围，把 `cel shading` 换成 `painterly, soft lighting, atmospheric`，并加强场景词
- 角色特征按"发型 → 眼睛 → 上衣 → 下装 → 鞋袜 → 配件"的顺序写，权重更稳

**写实**（`-Model realistic` 或 `-Model juggernaut`）：

```
portrait of <主体>, <光线>, <镜头>, <环境>, highly detailed, 85mm lens, film grain
```

- 负向用 `blurry, low quality, watermark, text, deformed, extra fingers, bad anatomy`（脚本已带默认值，不用重复）
- 人物照加 `natural skin texture, shallow depth of field` 效果最好

## 常用参数

| 需求 | 参数 |
| --- | --- |
| 竖版全身角色 | `-Width 832 -Height 1216`（anime/illustrious 默认） |
| 横版情景图 | `-Width 1216 -Height 832` |
| 方形头像 | `-Width 1024 -Height 1024` |
| 更快出图 | `-Steps 20`（质量略降） |
| 更强的提示词约束 | `-Cfg 7`（SDXL 超过 7 容易过饱和，别超） |
| 固定可复现 | `-Seed 12345`；不传则随机 |

分辨率保持 64 的倍数。SDXL 低于 1024 边长会掉质量，1024×1024 或 832×1216 是甜点。`-NoHires` 时别超过 1216 长边，开了 hires 也别超过 1248×1824（12GB 显存会开始 swap，出图时间翻几倍）。

## 重绘已有图片（img2img）

```powershell
$comfy = Join-Path $SKILL_ROOT 'scripts\comfy.ps1'
& $comfy -Prompt "<目标风格描述>" -Mode img2img -RefImage "D:\path\to\ref.png" -Denoise 0.55
```

- `-RefImage` 可以是绝对路径（脚本会复制进 `ComfyUI/input`），也可以是已经在那里的文件名
- `-Denoise` 0.35–0.5 保形多、改得少；0.55–0.7 是平衡点；0.8 以上基本重画
- 拿 3D 截图转二次元时，**必须**在负向加 `3d, cg, render, plastic, lowpoly`，否则塑料感会留下来

## 出图之后

1. 用 `read_image` 看一眼，确认没崩（手、脸、文字是重灾区）
2. 给用户时用 `present`（Web）或 `send_to_qq`（QQ 渠道），并附上用的 prompt 和参数
3. 批量出图就循环调用，每次换 `-Seed`；同一 prompt 出 4 张再挑是常规做法

输出默认落在 `D:\AI\Tmp\<yyyy-MM-dd>\comfy-out\`，用 `-OutDir` 可改。

## 下载模型

`fetch-model.ps1` 用分段并行 + 断点续传下载大文件，适合 hf-mirror.com（国内直连 HF 只有 200KB/s，镜像约 1–2MB/s）：

```powershell
& (Join-Path $SKILL_ROOT 'scripts\fetch-model.ps1') `
  -Url 'https://hf-mirror.com/<repo>/resolve/main/<file>.safetensors' `
  -OutFile 'D:\AI\ComfyUI\ComfyUI\models\checkpoints\<file>.safetensors' `
  -Threads 6
```

中途断掉就重跑同一条命令，`*.partN` 会从已有字节续传。镜像对长连接限流严重时（下载停在 0 字节、curl 进程还在），换 aria2：`aria2c -x 3 -s 3 -k 1M -c --retry-wait=5 -m 0 -d <目录> -o <文件名> <url>`，它自带分片与重试，实测能稳定跑完 6.5GB。

## 面部修复（Impact Pack）

`ComfyUI-Impact-Pack` 已装，检测模型是 `models\onnx\face_yolov8m.onnx`（ONNX 格式，走 `ONNXDetectorProvider`）。全身图里脸小容易糊时加 `-FaceFix`：

```powershell
& $comfy -Prompt "<全身图 prompt>" -Model anime -FaceFix -NoHires
```

- `-FaceDenoise 0.4` 脸部重绘幅度，太大脸会走样、太小等于没修
- `-FaceGuideSize 512` 裁出来的脸重绘到多大，再贴回原图
- 链路是首轮之后接一个 FaceDetailer：检测脸 → 裁切 → 按同一 prompt 重采样 → 贴回

**12GB 显存别把 `-FaceFix` 和 hires 一起开**：实测 `hires 1.25x + FaceFix` 会把队列卡死十几分钟（GPU 100%、显存拉满、日志不推进），单独用哪一个都正常。上面的例子因此带 `-NoHires`。要两样就分两次：先按默认 hires 出大图，再拿那张图走 `-Mode img2img -Denoise 0.4 -FaceFix -NoHires`。

## 排错

| 现象 | 处理 |
| --- | --- |
| `ComfyUI not found at 'D:\AI\ComfyUI'` | 装到别处了：传 `-ComfyHome <路径>` 或设 `COMFYUI_HOME` 环境变量 |
| `Checkpoint 'xxx' not found` | 模型没下完或文件名不对，按报错里列出的可用名字改 |
| `Value not in list: upscale_method` | latent 放大只认 `nearest-exact/bilinear/area/bicubic/bislerp`，像素放大才认 `lanczos` |
| 出图极慢、`nvidia-smi` 显存打满 | 12GB 上限：降 `-HiresScale`、降分辨率，或关掉别的吃显存的程序（UE 编辑器、别的 AI 工具） |
| 服务卡死不响应（interrupt 无效） | `Get-Process python \| Where-Object { $_.Path -like 'D:\AI\ComfyUI\*' } \| Stop-Process -Force` 后重跑，脚本会自动重启 |
| 出图全黑/全灰 | VAE 不匹配，换 `-Model` 预设，别混用 |
| 人物畸形、多手 | 加 `-Steps 35`、`-Cfg 6`，负向补 `extra limbs, fused fingers, mutated hands` |
| 端口 8188 被占 | `-Port 8189`（脚本会把 `--port` 传给新进程） |

## 边界

- 只管**本地出图**。模型下载用上面的 `fetch-model.ps1`，节点安装走 ComfyUI-Manager 或手动 clone。
- 视频/音频生成需要额外模型和节点，当前没配。
- 显存 12GB：WAI/Juggernaut 这类 6.5GB 的 SDXL 模型，首次加载约 40–60 秒；之后 1024 约 60 秒，832×1216 + hires 1.25x 约 90–125 秒（机器上同时跑 UE 编辑器或别的吃显存程序时更慢）。觉得卡就降到 `-HiresScale 1.25` 或 `-NoHires`。
- 生成的图**不带任何元数据保证**，要复现就记下返回的 `seed` 和 prompt。
