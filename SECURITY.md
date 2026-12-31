# 安全策略

Deliverables Radar 是一个本地运行的 Orca 插件：文件扫描、会话解析、卡片生成与配置写入都在本机完成，不会上传文件或账号凭据。

## 报告安全问题

如果你发现安全问题（例如配置合并可能破坏用户文件、路径穿越、凭据泄露或恶意输入处理问题），请不要在公开 Issue 中披露细节：

- 使用本仓库 GitHub Security 页面的 **Report a vulnerability**（Private vulnerability reporting）私下报告；或
- 如该功能不可用，请提交一个不含敏感细节的 Issue，说明希望私下联系。

报告时请尽量包含：

- 受影响的版本（`orca-plugin.json` 中的 `version`）
- 复现步骤与最小示例
- 可能的影响范围

我们会在确认后尽快修复，并在可行时通过新版本发布说明致谢（如你愿意）。

## 支持的版本

仅对 `main` 分支及最新发布版本提供安全修复。

## 本地权限说明

- 插件在 Orca 中以 `trusted-worker` 运行，在「设置 → Agent 支持」中按 Agent 分开关控制本地配置写入；若存量 Antigravity 环境已存在插件的 hooks 与规则且未被禁用，会在启动/扫描时自动安全补齐 `~/.gemini/config/mcp_config.json`（保留 `*.bak-deliverables` 备份）。
- 插件以 `node:sqlite` 的 `{ readOnly: true, timeout: 1000 }` 只读访问 Orca 的 `profile-state.db`、`agent-session-domain.db` 及 OpenCode / ZCode 本地会话库（仅用于识别会话与轮次），并只读扫描 Orca 已安装的图标主题插件目录；不写入、不上传，详见 README「本地数据访问与隐私声明」。
- 写入前会生成 `*.bak-deliverables` 备份，并只合并/移除 `deliverables-radar` 自己的键。
- 索引与中间状态存放在 `~/.orca/deliverables-radar/`。
