# 贡献指南

感谢你关注 Deliverables Radar！欢迎提交 Issue 和 Pull Request。

## 开发环境

- Orca 桌面端 `>= 1.4.276`
- Node.js（用于运行 `orca plugin` 命令和测试）

```bash
git clone https://github.com/nothingtosayyy/deliverables-radar.git
cd deliverables-radar
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
orca plugin dev load .
```

## 目录约定

- `src/entries/`：运行入口（worker、MCP server、hook bridge）
- `src/panel/`：右侧栏面板 UI 与 HTML
- `src/shared/`：面板与 worker 共享协议
- `src/core/`：分类、会话解析、卡片生成、集成写入等核心逻辑（`src/core/agents/` 为多 Agent 适配）
- `src/vendor/`：随插件打包的 Astryx / Citation 组件
- `tests/`：测试文件（使用 `orca/testing`）
- `scripts/`：开发与仓库检查脚本
- `docs/`：更新记录等文档
- `assets/`：图标、截图与 README 视觉素材

## 开发约定

- 每次产品改动递增 `orca-plugin.json` 中的 patch 版本号，并同步 `src/panel/panel-ui.ts`、`src/entries/mcp-server.mjs`、README 版本徽章与 `docs/更新记录.md`。
- 修改完成后至少运行：

```bash
orca plugin check . --json
orca plugin test . --json
node scripts/check-repo.mjs
```

- 新增或修改 Agent 解析/写入逻辑时，请同时补充 `tests/` 下的回归测试。
- 提交前请确认没有把临时文件、截图或密钥提交进仓库（`.gitignore` 已覆盖常见临时文件模式）。

## 提交 Pull Request

1. 从 `main` 创建分支并完成修改；
2. 确保本地校验与测试全部通过；
3. 在 PR 描述中说明改动目的、影响范围与验证方式；
4. 涉及配置写入器的改动，请说明是否保留了备份与撤销能力。
