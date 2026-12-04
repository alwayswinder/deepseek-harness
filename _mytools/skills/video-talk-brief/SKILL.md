---
name: video-talk-brief
description: 从视频链接取音轨、转成带时间戳的文字稿，再写出这个教学/演讲类视频讲了什么。用户贴 B 站（或本地媒体文件）说「这个视频讲了啥」「帮我转写这个视频」「总结一下这个演讲/课程」时使用。B 站免登录取音频，本机 GPU 跑 Whisper；首次使用会下载约 0.9GB 模型。
---

# 视频语音转写与内容介绍

处理的是**讲解类**内容：技术演讲、发布会分享、课程、访谈。目标不是复述字幕，而是让没看过的人知道这个视频讲了什么、值不值得看。

硬性顺序：**先拿到音轨，再做转写，通读全文，最后才写介绍**。跳过任何一步都会写出看起来像、但其实是猜的内容。

## 一句话调用

`SKILL_ROOT` 是加载技能时给出的 base directory（本文件所在目录）。

```powershell
$vt = Join-Path $SKILL_ROOT 'scripts\video-talk.ps1'
& $vt -Url 'https://www.bilibili.com/video/BV1xx411c7xx' -Language en
```

返回一个 JSON（日志走 stderr），关键字段：

| 字段 | 用途 |
| --- | --- |
| `ok` / `stage` / `error` | 失败时看 `stage` 定位在哪一步 |
| `title` / `owner` / `pubdate` / `desc` | 介绍开头的元信息，`desc` 常含官方简介，用来交叉验证 |
| `duration` / `segments` / `characters` | 判断视频长短、转写是否完整 |
| `transcript_txt` / `transcript_srt` / `segments_json` | 转写稿路径 |
| `mode` | `chunked`（默认）或 `pipeline` |
| `repeat_runs` | 疑似 Whisper 幻觉的区间，**必须核对后再决定是否采信** |
| `noise_segments` / `long_chunks` | 掌声等短碎片被折叠的段数；`pipeline` 模式下出现超长段时列出 |
| `elapsed_seconds` | 本次耗时 |

拿到路径后用 read 读 `transcript_txt`（长稿分段读），再写介绍。

## 流程

### 1. 取音轨（脚本自动）

- B 站：`/x/web-interface/view` 拿标题、UP 主、时长、简介、分 P；`/x/player/playurl`（`fnval=16`）取 DASH 音轨，最高码率那路；下载时带 `Referer`，否则 403。全程**不需要登录**。
- 其他平台：`yt-dlp -f ba`（要求某个 Python 环境装了 yt-dlp；本机系统 Python 有）。
- 本地文件：直接 `-File <path>`，PyAV 能解的容器都行（mp4/mkv/m4a/mp3/wav/webm）。
- 分 P 视频用 `-Page N` 指定。

### 2. 转写（脚本自动）

本地 Whisper，GPU 优先，模型从 `$DSH_HOME/data/video-talk-brief/models/` 读，没有才下载。输出三份：`.txt`（每行 `[mm:ss] 文本`）、`.srt`、`.segments.json`。

默认 `chunked`：按 30 秒窗口独立转写，每段时间戳都对得上真实位置。代价是句子在窗口边界被切断，偶尔出现「同一句话被拆成两段」或「窗口末尾插进一句道谢」。

`pipeline` 模式用 transformers 自带的长音频分块，速度快一点，但遇到掌声会把后面十几分钟的内容合并进同一个段，时间戳整段失真。只在 `chunked` 出问题时才用它对照。

### 3. 通读

- 先读 `title`、`desc`、`parts`，知道这场演讲在什么会议、什么主题、有没有分 P。
- 再按顺序读完 `transcript_txt`。**不要只读开头几段就下结论**：这类演讲通常前半段铺概念、后半段才给实操和结论，重点往往在最后三分之一。
- 碰到 `repeat_runs` 标记的区间：回到 `segments_json` 看上下文。这类区间通常出现在幻灯片切换、掌声、音乐处，模型会卡在同一个句式里。区间内的文字**不能当作讲者说过的话**；如果区间末尾夹着正常内容（比如长段英文），要单独确认边界，别整段丢弃。
- `.txt` 里连续 3 段以上的超短句会被折叠成 `[mm:ss-mm:ss] （N 段掌声/静音，转写已跳过）`，那行本身不是内容。零星插进句子中间的「Thank you very much」也要跳过——它通常是掌声或换页造成的幻觉。
- 转写里的专名几乎一定有错（`UE6` 被写成 `UV6`、`UEFN` 被写成 `USX`、人名、产品名）。用标题、`desc`、会议名、上下文校正；拿不准的保留原样并标注「转写存疑」。

### 4. 写内容介绍

固定结构，按视频长短伸缩：

```markdown
## 基本信息
| 标题 / 讲者 / 场合 / 时长 / 发布时间 |（能填几项填几项）

## 一句话概括
这个视频在讲什么、讲了多久、适合谁看。三行以内。

## 讲了什么（分节，带时间戳）
按演讲自己的结构分节，每节 2-6 句。时间戳来自转写，标在节标题或首句。

## 值得注意的几点
新功能、明确的时间表/承诺、限制条件、演讲者自己说的「还没做」。
```

要求：

- **时间戳必须来自转写**，不要自己编。节标题用 `（01:04–02:47）` 这种真实区间。
- 分清「视频里说的」和「我补充的背景」。补充的背景（比如这个功能在官方文档里的现状）单独一句标出来源，不要混进演讲内容。
- 讲者自嘲、跑题、现场玩笑可以略过；但「这个功能什么时候能用」「实验状态还是正式」这类信息不能略。
- 如果视频主要靠演示画面/PPT 传达（转写里满是「you can see here」「this node」），介绍里要说明：**结论来自讲解，画面细节没有逐帧核对**。
- 篇幅：10 分钟以内 200–400 字；10–30 分钟 500–800 字；30–60 分钟 800–1200 字；更长就多分节，不要靠堆形容词凑长度。
- 结尾给转写稿路径（markdown 链接），并说明是「自转写、非官方字幕」。

## 参数

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `-Url` / `-File` | — | 二选一。`BV` 号、`av` 号、完整链接、`b23.tv` 短链都认 |
| `-Page` | 1 | 分 P 序号，从 1 开始 |
| `-Model` | `small` | `small`（0.9GB，够总结）/ `medium` / `large-v3-turbo`（1.6GB，口音重、术语密时更准） |
| `-Language` | `auto` | 英文演讲写 `en`，中文写 `zh`。**中英混杂的素材用 `auto`**：实测强制 `zh` 会把中文段落吐成繁简混杂 |
| `-Mode` | `chunked` | `pipeline` 只用于对照排查；日常留默认 |
| `-OutDir` | `D:\AI\Tmp\<日期>\video-talk\<BV/文件名>` | 不传就按这个约定落盘 |
| `-ReuseAudio` | 关 | 同一视频重跑（换模型/换语言）时跳过下载，只重转写 |
| `-KeepWav` | 关 | 保留 16k wav，便于反复实验 |
| `-Mirror` | — | 模型下载慢时用 `https://hf-mirror.com` |
| `-AsrPython` | 自动 | 需要同时有 `av`/`torch`/`transformers`。本机是 `D:\AI\ComfyUI\python_embeded\python.exe`（`COMFYUI_HOME` 可覆盖） |
| `-DownloadPython` | 自动 | 只有 yt-dlp 那条路用得到 |

## 首次准备与环境

- 模型缓存在 `$DSH_HOME\data\video-talk-brief\models\<repo>--<name>`，一次下载反复用。`small` 约 0.9GB，按 1MB/s 要 15 分钟左右；下载中断会保留 `.part` 续传。
- 下载器不走 `huggingface_hub` 的 Xet 通道（那条路在本机会留下 0 字节 `.incomplete` 然后卡死），改成流式拉 `/resolve/main/<file>` 并校验 safetensors 头部。
- GPU：RTX 3060 上 40 分钟音频约 8.5 分钟（`small`，fp16），6 分钟音频约 30 秒。没有 CUDA 时自动走 CPU，慢 5–10 倍。
- 依赖装在 ComfyUI 的嵌入式 Python 里，**不要往那个环境 pip 装包**。

## 常见失败

| 现象 | 处理 |
| --- | --- |
| `bilibili api error -404/-403` | 视频失效、仅大会员/付费、或地区限制。如实报告，不要换接口硬绕 |
| `playurl returned no DASH audio track` | 同上；试 `-Page` 是否选错 |
| 转写大段重复 | `repeat_runs` 会标出来。跳过标记，核对边界后再用 |
| 专名错得离谱 | 用 `title`/`desc`/会议名校正；或换 `large-v3-turbo` 重跑 |
| 中文稿出现繁体 | 用 `-Language zh` 重跑，仍混就用 `auto` 并人工读一遍 |
| 模型下载卡在 0 字节 | 加 `-Mirror https://hf-mirror.com`；先删掉目标目录里的 `.incomplete`/`.part` |
| 显存不足 | 关掉 ComfyUI 等占卡进程；或删掉 `-Model` 降级 |

## 边界

- **没看过的画面不要描述**。这套流程只处理音轨。视频里的图表、代码、演示画面没有逐帧核对，写介绍时明确这一点。
- **不评价视频好不好**。用户问「讲了什么」，回答内容；要不要看由用户判断。可以客观陈述「这是实验性功能」「给出了时间表」这类事实。
- **不编造演讲里没有的观点**。转写读不懂、或模型明显错乱的地方，写「这段音质/字幕不可辨」，不要脑补。
- 一次只处理一个视频。要批量就逐个调用，别把几条音轨拼到一起转写。

## 文件

```
scripts\video-talk.ps1   编排：定位 Python/模型 → 取音频 → 转写 → 输出 JSON
scripts\fetch_bili.py    B 站元数据 + DASH 音轨下载（免登录、断点续传）
scripts\transcribe.py    PyAV 解码 → Whisper 转写 → txt/srt/segments + 幻觉区间
scripts\fetch_model.py   从 Hugging Face 流式下载并校验模型权重
```
