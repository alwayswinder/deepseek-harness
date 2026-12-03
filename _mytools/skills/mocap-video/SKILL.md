---
name: mocap-video
description: 用本机 ComfyUI 生成「视频动捕素材」——单角色、全身入画、静态机位、动作可辨的竖构图 mp4。用户说「生成动捕视频」「做个动捕素材」「拍一段动作给动捕用」「按这个姿势做个动作」时使用。默认以上次确认的正面全身站姿为起始帧，只讲清动作即可。
---

# 动捕素材视频生成

一段能喂给 Rokoko / Plask / DeepMotion / Blender 这类工具做视频动捕的素材，和"随便生成一条好看的视频"是两回事。硬性条件只有四条，但 AI 视频最容易在这四条上翻车：

1. **镜头绝对不能动**（不许跟拍、摇移、变焦、切镜）
2. **从头到脚全程完整入画**，脚不能被裁
3. **脚要踩稳**，不能滑动、不能踮脚
4. **角色与背景轮廓分明**，光照均匀，不能有衣摆/武器/旁人遮挡

所以本 skill 不走纯文生视频（构图收不住），而是**先定一张合格的全身起始帧，再用图生视频只让指定部位动**。身体和镜头被起始帧锁住，漂移只可能发生在动作部位。

## 职责边界（先看这条）

**你只负责把视频生成出来。成片质量如何、要不要重新生成，由用户判断。**

- 生成完就交付：文件路径 + 测量数据 + 抽帧对照图，然后停。
- **不要给合格/不合格的结论**，不写"这条可以""有瑕疵""要不要重跑一版"。好坏不是你要回答的问题。
- 用户说"重跑""再来一版""换个动作"才动手；没说就交这一条，一条就是一条。
- 唯一要主动处理的例外是流程故障：脚本报错、ComfyUI 起不来、超时、prompt 出错、没落文件。修好并如实说明，它们与画面质量无关。
- 测量照做、数据照列（`camera_locked`、`feet_planted`、各区域像素差），但只呈现读数，不把读数翻译成判决。

## 一句话调用

`SKILL_ROOT` 是加载技能时给出的 base directory（本文件所在目录）。

```powershell
$mocap = Join-Path $SKILL_ROOT 'scripts\mocap.ps1'
& $mocap -Action "raises her right arm until it is horizontal at shoulder height and points her index finger straight forward toward the camera, holds for one second, then lowers her arm back to her side"
```

返回 JSON：`ok`、`video`（绝对路径）、`elapsed`、`prompt_id`、`verify`（客观验收数据）。脚本自己检查 ComfyUI、提交、轮询、下载、跑验收，一次调用走完全程。

**动作说明用英文短语**（WAN 的文本编码器对英文更稳），写成"她做了什么"，不要写成镜头语言的句子。中文动作先翻译：

| 你说 | `-Action` 写 |
| --- | --- |
| 抬手指向前方 | `raises her right arm and points her index finger straight forward toward the camera, holds for one second, then lowers it` |
| 挥手打招呼 | `raises her right hand and waves it side to side three times, then lowers it` |
| 原地深蹲一次 | `slowly squats down until her knees are bent ninety degrees, then stands back up` |
| 转身 180 度 | `slowly turns her whole body one hundred and eighty degrees to face away from the camera` |
| 跳跃 | `bends her knees, jumps straight up leaving the floor, and lands on both feet` |

## 起始帧（默认已锁定）

不传 `-StartImage` 时，用 `assets\mocap_start_default.png`——正面全身、双脚平放、紧身衣便于看关节、纯灰棚地、光照均匀。这张是筛过四批 SDXL 输出后确认的，**换掉它之前先确认新图满足：正面、全身含鞋底、双脚平放不踮脚、看不到旁人遮挡**。

传自己的图：

```powershell
& $mocap -Action "<动作>" -StartImage "D:\path\to\start.png"
```

起始图建议竖构图，接近 832×1216。脚本会把它复制进 `ComfyUI\input` 再引用。

## 参数

| 需求 | 参数 |
| --- | --- |
| 默认 | 832×1216，121 帧（5.04 秒 @24fps），20 步，cfg 5，**实测约 30 分钟** |
| 赶时间（会截断动作） | `-Frames 81`（3.38 秒，约 15 分钟，多段动作演不完） |
| 更细 | `-Steps 24`（每加一步约 +1 分钟） |
| 画面更干净但慢 | `-PlainDecode`（普通解码，可能卡 20 分钟以上；默认走分块解码，约 2 分钟） |
| 固定可复现 | `-Seed 12345` |
| 换落盘目录 | `-OutDir "D:\AI\work\comfyui\mocap"` |
| 只要视频不验收 | `-SkipVerify` |

尺寸保持 16 的倍数，帧数用 `8n+1`。**别在 12GB 卡上超过 832×1216 / 121 帧**：显存会拉满到 11.5GB，再往上有 OOM 风险，出片时间也会翻倍。

**耗时大头在采样**：832×1216 在 3060 12GB 上实测 45–78 秒/步，20 步就是 15–26 分钟。降宽度到 `-Width 704 -Height 1056` 能省三分之一左右。

**帧数决定动作能演多长**。实测过一次反面：同样"抬起→保持→放下"的动作，121 帧能完整演完，81 帧只演到抬起就停住了，手举着没放下。多段动作（抬起 + 保持 + 放下、下蹲 + 起立）一律用默认 121 帧；只有单个姿势变化（单纯抬头、单纯转身）才缩到 81 帧。

## 动作说明怎么写

`-Action` 会被塞进这个模板：

```
Static locked-off camera. A woman stands still facing the camera in a plain grey studio.
She {ACTION}. Her feet, legs, hips and the camera never move. Even soft lighting, sharp focus throughout.
```

所以：

- **只写她做的动作**，不要写"镜头推进""环绕"——模板已经把机位钉死
- **带上节奏**（"holds for one second""then lowers it"），否则模型会把动作拉满整段
- **明确说明哪些部位不动**（"feet stay planted"），能显著降低脚部滑动
- 幅度要克制：WAN 5B 会把夸张描述演成剧烈动作，导致躯干跟着后仰、脚跟着挪
- 动作本身别太复杂，5 秒塞不下两个以上的动作

## 产出数据：照测照报，不下结论

脚本跑完会返回 `verify`，原样列给用户即可。**先看几何位移，再看像素差**——两者含义完全不同：

| 指标 | 常见读数 | 含义 |
| --- | --- | --- |
| `camera_locked` | True（背景位移 `(0,0)`） | False 表示镜头在动 |
| `feet_planted` | True（脚部位移 `(0,0)`） | False 表示脚在滑，动捕会算出错误位移 |
| `background_*` 像素差 | < 1.0 | **只反映亮度稳定性**，不反映运动 |
| `feet` 像素差 | < 2.0 | 同上 |
| `calves` / `hips` | < 1.5 | 轻微连带 |
| `head` / `torso` | 动作在哪个部位，哪个就 > 1 | 确认动作确实发生了 |

那列只是读数刻度，不是判定门槛；达标与否由用户说了算。

为什么要分开看：相位相关/像素差在纯灰棚拍背景上会把**解码闪烁**误判成镜头移动。实测过两条素材，背景像素差 0.07 和 0.61，几何位移却都是 `(0,0)`——差的那条是分块解码的亮度接缝，不是镜头在动。脚本用穷举位移匹配（±5 像素）投出最常见的偏移量，只有非零才算真移动。

抽帧只做取证：把首末帧加若干中间帧拼成对照图附在交付里，覆盖**脚是否平放**、**手部是否清晰**、**动作幅度**。图是给用户看的证据，看完不写评语。

手动复验：

```powershell
& 'D:\AI\ComfyUI\python_embeded\python.exe' (Join-Path $SKILL_ROOT 'scripts\verify_mocap.py') "<video.mp4>"
```

## 已知坑

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 手臂在保持阶段慢慢下沉 | 模型对"保持"的理解弱 | 提示词里写死"holds still at shoulder height without dropping"，并把 `-Frames` 压到 81 |
| 脚在画面里滑动 | 动作描述太激烈，或起始帧本身就是踮脚 | 起始帧必须双脚平放；`-Action` 里补"feet stay planted" |
| 镜头轻微漂移 | 用了纯文生视频，没接起始图 | 必须走 I2V，起始图是锁镜头的唯一手段 |
| 抬头幅度夸张到 90 度 | 动作幅度没约束 | 写"only a few degrees"这类限定 |
| 手部糊/多指 | 5B 模型的手部能力上限 | 不擅自改用户给的动作；用户要换动作再换，否则按原动作重跑 |
| 地面没有网格参照 | SDXL 画不出规整地面网格 | 用木地板/胶带标记的起始图；纯位移动作才刚需 |
| **采样跑完了却迟迟不出图** | 普通 `VAEDecode` 在 832×1216 上会卡 20 分钟以上 | 默认已用 `VAEDecodeTiled`（tile 256 / overlap 64，约 2 分钟）；要更干净用 `-PlainDecode`，代价是可能等 20 分钟以上 |
| 出片极慢、显存打满 | 12GB 上限 | 降 `-Frames`/分辨率；关掉 UE 编辑器等吃显存的程序 |
| 服务卡死 | interrupt 无效 | 杀掉 `D:\AI\ComfyUI\python_embeded\python.exe` 后重跑 |

## 交付

1. `present` 交 mp4 + 四帧对照图（脚本在 `-OutDir` 里同时生成 `_sheet.png`）
2. 汇报只列事实：分辨率 / 帧数 / 时长 / 耗时 / seed、`verify` 原文、抽帧图路径。不写质量评价、不写改进建议、不问要不要重跑。
3. 用户要"逐帧检查支撑脚"时，抽出满足 `8n+1` 的中间帧逐张看，别只看首末帧
4. 用户明确说"重跑/再来一版/换动作"才重新生成，并在交付里带上新的 seed

## 边界

- 只管**生成素材**。真正的动捕解算（骨架提取、重定向）不在这里
- 模型依赖：`wan2.2_ti2v_5B_fp16` + `umt5_xxl_fp8_e4m3fn_scaled` + `wan2.2_vae`，缺了脚本会报错并提示
- AI 生成的人体在关节处可能不合解剖学，**动捕精度达不到实拍水平**。这是一句能力事实，交付时带一句即可，别展开成质量评价或改进建议
