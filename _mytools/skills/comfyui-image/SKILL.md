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
& $comfy -Prompt "1girl, twin braids, yellow cardigan, cel shading, sunny plaza" -Model anime
```

返回 JSON：`ok`、`images`（绝对路径数组）、`elapsed`、`seed` 等。脚本会自己检查服务、没启动就拉起来（约 20 秒），所以调用方不用先探测端口。每次 shell 调用是独立进程，定位和调用要放在同一次调用里。

## 模型

| `-Model` | 实际 checkpoint | 架构 | 适合 | 默认尺寸 |
| --- | --- | --- | --- | --- |
| `realistic` | Realistic Vision V6.0 fp16 | SD1.5 | 写实照片、人像、材质参考 | 512×768 |
| `anime` | Animagine XL 4.0 | SDXL | 二次元、赛璐璐、角色设计原画 | 832×1216 |

也可以直接传 checkpoint 文件名（`-Model xxx.safetensors`），此时按 SDXL 的默认参数处理。脚本会先校验文件存在，不存在就报错并列出可用的。

**别用写实模型画二次元**：它会把人画成真人。**也别用动漫模型画写实照片**：会出塑料感。

## 提示词

模型吃 Danbooru 风格的 tag 加自然语言，逗号分隔，不用长句。

**二次元 / 赛璐璐**（默认 `-Model anime`）：

```
masterpiece, best quality, very aesthetic, anime screencap, cel shading, flat color,
clean lineart, vivid colors, 1girl, <角色特征>, <动作>, <场景>, detailed background
```

- `cel shading` + `flat color` 是赛璐璐的核心，缺了会滑向厚涂
- 负向必须压 `painterly, soft shading, gradient shading, realistic, 3d, cg, render, plastic, lowpoly, doll`
- 想要吉卜力/新海诚那种氛围，把 `cel shading` 换成 `painterly, soft lighting, atmospheric`，并加强场景词
- 角色特征按"发型 → 眼睛 → 上衣 → 下装 → 鞋袜 → 配件"的顺序写，权重更稳

**写实**（`-Model realistic`）：

```
portrait of <主体>, <光线>, <镜头>, <环境>, highly detailed, 85mm lens, film grain
```

- 负向用 `blurry, low quality, watermark, text, deformed, extra fingers, bad anatomy`
- 人物照加 `natural skin texture, shallow depth of field` 效果最好

## 常用参数

| 需求 | 参数 |
| --- | --- |
| 竖版全身角色 | `-Width 832 -Height 1216`（anime 默认） |
| 横版情景图 | `-Width 1216 -Height 832` |
| 方形头像 | `-Width 768 -Height 768` |
| 更快出图 | `-Steps 20`（质量略降） |
| 更强的提示词约束 | `-Cfg 7`（SDXL 超过 7 容易过饱和，别超） |
| 固定可复现 | `-Seed 12345`；不传则随机 |

分辨率保持 64 的倍数。SDXL 低于 1024 边长会掉质量，1024×1024 或 832×1216 是甜点。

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

## 排错

| 现象 | 处理 |
| --- | --- |
| `ComfyUI not found at 'D:\AI\ComfyUI'` | 装到别处了：传 `-ComfyHome <路径>` 或设 `COMFYUI_HOME` 环境变量 |
| `Checkpoint 'xxx' not found` | 模型没下完或文件名不对，按报错里列出的可用名字改 |
| `ComfyUI did not answer ... within 180s` | 看 `D:\AI\ComfyUI\ComfyUI\user\comfyui.log`；多半是显存被别的进程占了 |
| 出图全黑/全灰 | VAE 不匹配，换 `-Model` 预设，别混用 |
| 人物畸形、多手 | 加 `-Steps 35`、`-Cfg 6`，负向补 `extra limbs, fused fingers, mutated hands` |
| 服务卡死不响应 | `Get-Process python \| Where-Object { $_.Path -like 'D:\AI\ComfyUI\*' } \| Stop-Process -Force` 后重跑，脚本会自动重启 |
| 端口 8188 被占 | `-Port 8189`（脚本会把 `--port` 传给新进程） |

## 边界

- 只管**本地出图**。ComfyUI 的 MCP 接入、模型下载、节点安装不在这里。
- 视频/音频生成需要额外模型和节点，当前没配。
- 显存 12GB：SDXL 单张 832×1216 首次含模型加载约 20 秒，之后 10 秒上下；并发两张会排队，不要并行发多个请求。
- 生成的图**不带任何元数据保证**，要复现就记下返回的 `seed` 和 prompt。
