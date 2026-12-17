# qq-chat-preset

给 QQ 渠道单独用的 DSH 预设。显示名 **chat 模式**，内部 id `qq-chat`。

- 插件组合沿用内置 `standard`，只把 `compaction-basic.thresholdRatio` 设为 `0.35`。
- Host 半边包一层 `sessionController.create`：有效目录是 QQ 工作区（当前为 `E:\AI\DSH\_mytools\chat`）的新会话，显式设为 `agentPreset: 'qq-chat'`。QQ 插件的 `/new`、以及 QQ 会话创建的 `new_once` / `new` 定时会话都会经过这里。
- QQ 工作区以外的新会话不传 `agentPreset` 时仍使用 standard 的默认配置。
- 已开始的会话由 DSH 锁定预设，不能原地改用这个新预设；只影响之后创建的会话。
- 第三方 `dsh-qq-plugin` 不需要修改。若 QQ 插件以后自己传入 `agentPreset`，本插件仍会在 QQ 工作区把它路由到 `qq-chat`。

## 验证

```powershell
node --test _mytools/Plugins/qq-chat-preset/test.mjs
```

安装后可用 `dsh --profile desktop-preview --dump-config` 查 `preset-qq-chat`，以及在线通过 `agentPresets.list()` 确认显示名和激活状态。
