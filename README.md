# Deliverables Radar

<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="Deliverables Radar：按真实会话轮次展示当前轮次、最近轮次与历史交付物，过滤过程脚本并同步右侧栏与聊天尾卡片" />
</p>

<p align="center">
  <a href="https://github.com/nothingtosayyy/deliverables-radar"><img src="https://img.shields.io/badge/version-0.1.30-2563eb?style=flat-square" alt="version 0.1.29" /></a>
  <a href="https://github.com/nothingtosayyy/deliverables-radar/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/nothingtosayyy/deliverables-radar/ci.yml?branch=main&style=flat-square" alt="CI status" /></a>
  <img src="https://img.shields.io/badge/Orca-%E2%89%A51.4.276-111827?style=flat-square" alt="Requires Orca 1.4.276 or newer" />
  <img src="https://img.shields.io/badge/tests-35%20passed-16a34a?style=flat-square" alt="tests 35 passed" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-64748b?style=flat-square" alt="MIT license" /></a>
</p>

**Deliverables Radar 是一个 Orca 插件**：它把每轮对话真正交付的文档、表格、网页和图片整理出来，收进右侧「交付物」面板，并在对话末尾生成可点击的交付物卡片。过程脚本、临时文件和源码模块默认折叠，不再淹没真正的成果。

## 它解决什么问题

- **当前 / 最近轮次交付物**：按会话记录里的真实轮次分组，而不是按修改时间猜测。当前轮次没有产物时，自动切换为「最近轮次交付物」。
- **历史交付物**：其余轮次的交付物始终保留在「历史交付物」分组中，默认折叠，不互相覆盖。
- **过滤噪声**：自动隐藏或折叠 `build_v14.py`、`*.tpl.html`、`~$*.docx`、内部源码模块等过程文件；需要时可在设置中关闭「过滤过程交付物」。
- **删除不丢条目**：当前 / 最近轮次的交付物被删除后，仍保留卡片并将文件名划线、卡片置灰；聊天卡片同样保留并置灰。
- **无感刷新**：自动更新只原位更新数据，不切换标签、不展开分组、不闪烁、不滚动。
- **文件操作**：点击文件名按设置用默认应用或 Orca 打开；支持「打开文件夹」「复制路径」「定位」高亮，文件图标直接取自本机 Orca 文件主题。
- **100% 本地运行**：不发起额外网络请求，不调用额外模型，不创建子代理。

## 界面预览

<p align="center">
  <img src="./assets/screenshot-dark.png" width="100%" alt="Deliverables Radar 深色模式：左侧聊天内容与右侧交付物侧栏面板" />
</p>

<details>
<summary>查看浅色模式截图</summary>
<p align="center">
  <img src="./assets/screenshot-light.png" width="100%" alt="Deliverables Radar 浅色模式截图" />
</p>
</details>

## 支持的 Agent

Orca 当前 **28 个 Agent 均已完成会话目录登记**，但登记不等于全部完成精确解析或对话尾集成适配。按实际实现情况分级如下：

> 覆盖声明：专用解析器 10 个；通用 JSON/JSONL 解析 17 个（其中多数未逐一实测，仅覆盖常见结构）；Devin 为工作区扫描兜底。对话尾卡片集成仅实现了 20 个 Agent 的配置写入器，另外 8 个未适配（包括本机 Orca 可用的 DSH）。设置页只显示“Orca 当前可用 ∩ 插件已实现集成”的 Agent。

| 能力 | Agent |
| --- | --- |
| **专用解析器（精确格式）** | Antigravity、Qoder / Qoder CN、Claude Code、CodeBuddy、Codex、Gemini CLI、OpenCode / OpenCode 2、ZCode |
| **目录探测 + 通用 JSON/JSONL 事件解析** | Pi / OMP / Prime Agent、Copilot、DSH、Qwen Code、Cursor、Kimi、MiMo Code、Droid、Grok、Muse、JCode、Kiro、Hermes、Amp、Command Code |
| **云端优先，工作区扫描兜底** | Devin（若本地无会话记录，自动降级为工作区文件扫描） |

**对话尾卡片集成**（仅在设置中按 Agent 开启，安全合并并备份现有配置；共已实现 20 个 Agent，且只显示 Orca 当前可用且已适配集成的 Agent）：

- Hook 型：Antigravity、Qoder / Qoder CN、Claude Code
- MCP + 规则型：Codex、Gemini CLI、Qwen Code、CodeBuddy、Kiro、Cursor、Copilot、OpenCode / OpenCode 2、Pi / OMP / Prime Agent
- MCP 型：ZCode、Droid、Grok、Amp
- 其余 8 个 Agent（MiMo Code、Devin、Kimi、Muse、DSH、JCode、Hermes、Command Code）暂无自动对话尾集成：右侧栏仍可查看轮次解析结果，或由 Agent 手动调用 MCP 工具 `deliverables_summarize`

> 限制说明：未提供本地会话记录的云端 Agent 无法做到真实轮次归属；通用事件解析对未实测 Agent 仅覆盖常见 JSON/JSONL 结构。

## 工作原理

<p align="center">
  <img src="./assets/readme/workflow.svg" width="100%" alt="工作流程：会话来源 → 真实轮次分组 → 右侧栏与聊天卡片" />
</p>

1. **发现会话**：按 agent 目录查找本地 transcript（含 Claude JSONL、Codex rollout/zstd、Gemini 聊天 JSON、OpenCode SQLite、Pi JSONL、Copilot/DSH 事件流等），并过滤 hook 注入的合成消息与 sidechain 子代理消息。
2. **按轮次分组**：把工具写入、命令产出和轮次时间窗内生成的文件归属到对应轮次，取最近一个真正产出主交付物的轮次作为当前 / 最近轮次，其余进入历史交付物。
3. **分类与排序**：按意图（报告 / 表格 / 视觉 / 代码）和相关性排序主交付物，过滤过程噪声。
4. **双端呈现**：通过 worker 推送到右侧栏面板与状态栏；Hook 或 MCP 工具 `deliverables_summarize` 在回复末尾生成 `::orca-visual` 卡片。

## 安装与使用

```bash
git clone https://github.com/nothingtosayyy/deliverables-radar.git
cd deliverables-radar
orca plugin dev load .
```

也可以直接让 Orca 从仓库安装：

```bash
orca plugin install https://github.com/nothingtosayyy/deliverables-radar.git
```

首次使用后，在 Orca 右侧栏打开「交付物」面板（或点击状态栏「交付物」/ 命令「打开交付物面板」）：

- 在「设置」→「对话集成」开启「对话末尾自动生成卡片」，插件会为本机已安装的 agent 安全写入 hook / MCP / 规则配置，并在修改前保留 `*.bak-deliverables` 备份。
- 切换「点击文件名称时」选择默认用系统应用打开还是 Orca 内打开。
- 默认开启「过滤过程交付物」；关闭后可查看代码模块、辅助图片与过程脚本。
- 面板底部「关于」可查看作者、版本与支持范围。

内置命令：

| 命令 | 说明 |
| --- | --- |
| `打开交付物面板` | 显示右侧栏交付物面板 |
| `刷新交付物列表` | 强制重新扫描当前工作区 |
| `打开首个主交付物` | 打开当前轮次 / 最近轮次的首个主交付物 |

## 设置与安全

### 本地数据访问与隐私声明

- **只读访问 Orca 私有 SQLite 数据库**（用于识别当前激活的顶栏会话）：
  - `profile-state.db`（位于 Orca 配置目录，如 Windows `%APPDATA%\orca\profiles\<profile>\profile-state.db`）：仅只读查询 `profile_state_documents` / `profile_state_document_parts` 中的 `workspaceSession` 状态（`activeTabIdByWorktree`、`activeGroupIdByWorktree`、`tabGroups`），用于判断当前工作区激活的顶栏标签。
  - `agent-session-domain.db`（位于 Orca 配置目录，如 Windows `%APPDATA%\orca\agent-session-domain.db`）：仅只读查询 `agent_session_records` 的 `record_json`，将活动聊天标签（`orcaSessionId`）映射到原生 provider 会话 ID。
  - 访问方式全部通过 Node.js 内置 `node:sqlite` 的 `{ readOnly: true }`：**严格只读、仅本机、不写入不修改、不上传任何数据**。文件监听 `watchActiveSession` 也只观察这些数据库/WAL 文件的变化，不写入。
  - 以上读取是因为 Orca 目前没有公开 Host API 暴露“当前激活标签/会话”；一旦 Orca 提供公开 Host API，将迁移到该 API 并移除直接数据库读取。
- 本地读取各 Agent 的会话记录（transcript）用于分析轮次；不会读取或上传账号凭据、密钥或认证文件。
- 不会发起额外网络请求，不会创建自定义 agent 或子代理。
- 本地索引与解析结果写入 `~/.orca/deliverables-radar/`；聊天卡片 HTML 通过 Orca 的 `chat-scratch` 目录生成。
- 插件面板打开/定位文件仅允许当前工作区或当前已扫描交付物列表内的路径（`deliverables.open` 对 `system` / `reveal` 模式同样执行该限制）。

### 对话集成写入范围

在「设置」→「对话集成」中只列出 Orca 当前检测为可用的 Agent（以 `orca agent installed` 为准；未安装 CLI 或在 Orca 设置中被禁用的 Agent 不显示），可按 Agent 分别开启或关闭集成开关。启用某个 Agent 时，还会要求对应本机配置/工具目录已存在，且只写入 `deliverables-radar` 自己的键；写前生成 `*.bak-deliverables` 备份，关闭开关会移除插件自己的键并删除插件创建后变空的规则文件。不会为未安装的工具创建配置目录。Qoder CN 仅在安装了 Orca 调用的 `qoderclicn` CLI（`~/.qoder-cn/bin`、`~/.qoder-cn/entry` 或 PATH）时才会出现，仅存在 `~/.qoder-cn` 数据目录不算可用。

| Agent | 被修改的配置文件 |
| --- | --- |
| Antigravity（需已存在 `~/.gemini/config`、`~/.gemini/antigravity` 或 `~/.gemini/antigravity-cli`） | `~/.gemini/config/hooks.json`（PreInvocation/PostInvocation）、`~/.gemini/config/rules/deliverables-radar.md` |
| Qoder CLI（需已存在 `~/.qoder`） | `~/.qoder/settings.json`（`hooks.Stop` + `mcpServers`）、`~/.qoder/mcp.json` |
| Qoder CN（需已安装 `qoderclicn` CLI，位于 `~/.qoder-cn/bin`、`~/.qoder-cn/entry` 或 PATH；仅存在 `~/.qoder-cn` 数据目录不算可用） | `~/.qoder-cn/settings.json`（`hooks.Stop` + `mcpServers`）、`~/.qoder-cn/mcp.json` |
| Claude Code（需已存在 `~/.claude` 或 `~/.claude.json`） | `~/.claude/settings.json`（`hooks.Stop`）、`~/.claude.json`（`mcpServers`）、`~/.claude/CLAUDE.md`（标记块） |
| Codex（需已存在 `~/.codex`） | `~/.codex/config.toml`（`[mcp_servers.deliverables-radar]`）、`~/.codex/AGENTS.md`（标记块） |
| Gemini CLI（需已存在 `~/.gemini/settings.json` 或 `~/.gemini/tmp`） | `~/.gemini/settings.json`（`mcpServers`）、`~/.gemini/GEMINI.md`（标记块） |
| Qwen Code（需已存在 `~/.qwen` 或 `~/.qwen-code`） | `~/.qwen/settings.json` 或 `~/.qwen-code/settings.json`（`mcpServers`）、对应目录的 `QWEN.md`（标记块） |
| CodeBuddy（需已存在 `~/.codebuddy`） | `~/.codebuddy/settings.json`（`mcpServers`） |
| Kiro（需已存在 `~/.kiro`） | `~/.kiro/settings/mcp.json`（`mcpServers`） |
| Cursor（需已存在 `~/.cursor`） | `~/.cursor/mcp.json`（`mcpServers`）、`~/.cursor/rules/deliverables-radar.mdc` |
| Copilot（需已存在 `~/.copilot`） | `~/.copilot/mcp-config.json`（`mcpServers`）、`~/.copilot/AGENTS.md`（标记块） |
| OpenCode / OpenCode 2（需已存在 `~/.config/opencode`、`~/.local/share/opencode`、`~/.local/share/opencode2` 或 `~/.opencode.json`） | `~/.config/opencode/opencode.json` 或 `~/.opencode.json`（`mcp`）、`~/.config/opencode/AGENTS.md`（标记块） |
| Pi（需已存在 `~/.pi/agent` 或 `~/.pi`） | `~/.pi/agent/mcp.json`（`mcpServers`）、`~/.pi/agent/AGENTS.md`（标记块） |
| OMP（需已存在 `~/.omp/agent` 或 `~/.omp`） | `~/.omp/agent/mcp.json`（`mcpServers`）、`~/.omp/agent/AGENTS.md`（标记块） |
| Prime Agent（需已存在 `~/.prime/agent` 或 `~/.prime`） | `~/.prime/agent/mcp.json`（`mcpServers`）、`~/.prime/agent/AGENTS.md`（标记块） |
| ZCode（需已存在 `~/.zcode`） | `~/.zcode/cli/config.json`（`mcp.servers`） |
| Droid（需已存在 `~/.factory`） | `~/.factory/mcp.json`（`mcpServers`） |
| Grok（需已存在 `~/.grok`） | `~/.grok/config.toml`（`[mcp_servers.deliverables-radar]`） |
| Amp（需已存在 `~/.config/amp`） | `~/.config/amp/settings.json`（`amp.mcpServers`） |

> 规则文件中的标记块为 `<!-- deliverables-radar:start -->` … `<!-- deliverables-radar:end -->`；关闭时会精确移除该块，若文件仅包含该块则删除文件。

## 本地开发与验证

```bash
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
orca plugin dev load .
node scripts/probe-agents.mjs
node scripts/check-repo.mjs
```

`scripts/probe-agents.mjs` 为只读探测脚本，可查看本机各 agent 的会话目录、格式与解析出的轮次数；`scripts/check-repo.mjs` 用于校验清单、README 资源引用与仓库临时文件。

### 仓库结构

```text
src/entries/   运行入口（worker、MCP server、hook bridge）
src/panel/     右侧栏面板 UI 与 HTML
src/shared/    面板与 worker 共享协议
src/core/      分类、会话解析、卡片生成、Agent 适配与集成写入
src/vendor/    随包打包的 Astryx / Citation 组件
tests/         单元与回归测试
scripts/       探测与仓库检查脚本
docs/          更新记录
assets/        图标、截图与 README 视觉素材
```

## 参与贡献

欢迎提交 Issue 与 Pull Request：

- 参与开发前请阅读 [CONTRIBUTING.md](./CONTRIBUTING.md) 与 [AGENTS.md](./AGENTS.md)（含插件目录合规检查清单）
- 行为准则见 [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)
- 安全问题请按 [SECURITY.md](./SECURITY.md) 私下报告，不要公开披露细节
- 提交前请运行 `orca plugin check . --json`、`orca plugin test . --json` 与 `node scripts/check-repo.mjs`

## 更新记录

版本变更见 [docs/更新记录.md](./docs/更新记录.md)。每次产品改动递增 patch 版本号。

## 开源许可

MIT License。UI 组件基于 [Meta Astryx](https://github.com/meta/astryx)（`@astryxdesign/core`，MIT）与 React / ReactDOM（MIT），详见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
