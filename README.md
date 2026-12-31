# Deliverables Radar

**中文** | [English](./README.en.md)

![Deliverables Radar：按真实会话轮次展示当前轮次、最近轮次与历史交付物，过滤过程脚本并同步右侧栏与聊天尾卡片](./assets/readme/hero.svg)

[![version 0.1.59](https://img.shields.io/badge/version-0.1.59-2563eb?style=flat-square)](https://github.com/nothingtosayyy/deliverables-radar) [![CI status](https://img.shields.io/github/actions/workflow/status/nothingtosayyy/deliverables-radar/ci.yml?branch=main&style=flat-square)](https://github.com/nothingtosayyy/deliverables-radar/actions/workflows/ci.yml) ![Requires Orca 1.4.276 or newer](https://img.shields.io/badge/Orca-%E2%89%A51.4.276-111827?style=flat-square) ![tests 93 passed](https://img.shields.io/badge/tests-93%20passed-16a34a?style=flat-square) [![MIT license](https://img.shields.io/badge/license-MIT-64748b?style=flat-square)](./LICENSE)

**Deliverables Radar 是一个 Orca 插件**：它把每轮对话真正交付的文档、表格、代码与可视化成果整理出来，收进右侧「交付物」面板，并在支持 Orca Chat 模式的对话末尾生成可点击的交付物卡片。过程脚本、构建模板与临时文件默认折叠，不再淹没真正的成果。

## 核心能力

- **按真实轮次分组**：依据会话记录中的真实轮次展示「当前轮次交付物」，当前轮次尚未产出时自动展示「最近轮次交付物」，避免按文件修改时间误判。
- **历史不丢失**：过往轮次的产物始终保留在「历史交付物」折叠分组中，不互相覆盖。
- **过程噪声过滤**：自动识别并折叠 `scripts/` 辅助脚本、`build_*.py`、`*.tpl.html`、`~$*.docx` 等过程文件；需要时可在「设置 → 内容」关闭「隐藏过程文件」查看全部。
- **删除保留状态**：当前或最近轮次交付物被删除后仍保留条目，并将文件名划线、卡片置灰提示。
- **多语言界面支持**：支持跟随 Orca，以及**简体中文**、**繁體中文**、**English**、**日本語**、**한국어**、**Français**、**Deutsch**、**Español** 共 8 种语言（同步面板、状态栏与对话末尾卡片）。
- **100% 本地运行**：不发起额外网络请求，不调用额外模型，不上传对话或工作区文件。

## 真实场景预览

以下 4 张截图均基于当前版本的真实插件面板、Astryx 组件库、Orca 主题文件图标与 `::orca-visual` 对话尾卡片渲染，涵盖**文档交付**与**代码开发**两类典型工作流及中/英、深/浅主题：

### 1. 中文 · 文档交付场景（浅色模式）

导出正式 DOCX 报告、交互式架构预览 HTML 与高清导图时，自动突出主交付物并将 `build_spec_v14.py`、模板 HTML 与旧版草稿折叠进过程文件：

![中文文档交付场景截图（浅色模式）：左侧 Orca Chat 回复末尾交付物卡片与右侧交付物侧栏](./assets/screenshot-doc-zh.png)

### 2. 中文 · 代码开发场景（深色模式）

实现 TypeScript CLI 脚本、API 接口文档与交互式测试覆盖率报告时，聚焦真实工程产物并自动过滤 `scripts/` 下的打包与测试夹具辅助脚本：

![中文代码开发场景截图（深色模式）：左侧 Chat 尾卡片与右侧交付物面板展示代码与报告成果](./assets/screenshot-code-zh.png)

### 3. English · Document Workflow（Dark Mode）

英文界面下的文档与可视化交付场景，右侧栏、状态栏与 Chat 末尾卡片均自动切换为英文文案并保留过程文件折叠：

![English Document Workflow screenshot in Dark Mode showing inline deliverables card and sidebar](./assets/screenshot-doc-en.png)

### 4. English · Code Workflow（Light Mode）

英文界面下的代码开发交付场景，清晰归集 CLI 入口、API 文档与覆盖率报告，将构建脚本归入 `Other Files`：

![English Code Workflow screenshot in Light Mode showing TypeScript CLI, API docs, and coverage report](./assets/screenshot-code-en.png)

## 支持的 Agent

Orca 中不同 Agent 支持两种运行形态：**Chat 模式**（支持右侧栏归集 + 回复末尾 `::orca-visual` 卡片）与**终端模式**（支持右侧栏归集与轮次解析，终端界面本身不渲染内联卡片）：

| 支持级别 | Agent | 能力范围 |
| --- | --- | --- |
| **完整支持** | Antigravity | Orca Chat 模式 + 右侧栏交付物归集 + 回复末尾卡片 |
| **完整支持** | Qoder CLI | Orca 终端模式 + 右侧栏交付物归集与轮次解析 |
| **完整支持** | OpenCode、OpenCode 2 | Orca Chat 模式 + 右侧栏交付物归集（v1/v2 SQLite 实机验证）+ 回复末尾卡片 |
| **实验性支持（Beta）** | Claude Code、Codex、Qoder CN、CodeBuddy、Pi、OMP、Copilot、Grok | 右侧栏交付物归集 + 回复末尾卡片（Orca Chat 模式） |

> 说明：实验性支持（Beta）工具可能存在轻微适配偏差，仅影响交付物的识别与展示效率。在「设置 → Agent 支持」中，每个工具由总开关控制全部功能：开启后整理右侧栏交付物并在支持的 Chat 模式回复末尾生成卡片；关闭后该工具会话窗口内的右侧栏同步停用，并清理插件写入的本地配置。只有已在 Orca 安装并启用的工具才会开放开关，未安装项仅只读展示状态。

## 工作原理

![工作流程：会话来源 → 真实轮次分组 → 右侧栏与聊天卡片](./assets/readme/workflow.svg)

1. **发现会话**：按 Agent 目录查找本地 transcript（含 Claude JSONL、Codex rollout/zstd、OpenCode v1/v2 SQLite、Pi JSONL、Copilot 事件流、Qoder JSONL 等），并过滤 hook 注入的合成消息与 sidechain 子代理消息。
2. **按轮次分组**：把工具写入、命令产出（含 Bot 工作区跨目录生成的合法交付物）和轮次时间窗内生成的文件归属到对应轮次，取最近一个真正产出主交付物的轮次作为当前 / 最近轮次，其余进入历史交付物。
3. **分类与排序**：按意图（报告 / 表格 / 视觉 / 代码）和相关性排序主交付物，过滤过程噪声与 Bot 内部记忆/配置文件（如 `bot.json`、`memory/journal/**`）。
4. **双端呈现**：通过 worker 推送到右侧栏面板与状态栏；Hook 或 MCP 工具 `deliverables_summarize` 在支持 Chat 模式的回复末尾生成 `::orca-visual` 卡片。

## 安装与使用

```bash
git clone https://github.com/nothingtosayyy/deliverables-radar.git
cd deliverables-radar
orca plugin dev load .
```

也可以直接从 Orca 社区插件目录或仓库安装：

```bash
orca plugin install https://github.com/nothingtosayyy/deliverables-radar.git
```

首次使用后，在 Orca 右侧栏打开「交付物」面板（或点击状态栏「交付物」/ 运行命令「打开交付物面板」）：

- 在「设置 → Agent 支持」中通过每个 Agent 的唯一总开关启用对应工具，开启后提供右侧栏交付物归集，并为支持 Orca Chat 模式的工具安全写入 hook / MCP / 规则配置（写前保留 `*.bak-deliverables` 备份）。
- 在「设置 → 外观」中可配置**主题**（`跟随 Orca` / `浅色` / `深色`）、**卡片大小**（`小` / `中` / `大`）与**语言**（`跟随 Orca` 或 8 种内置语言），同步面板、图标与 Chat 卡片外观。
- 在「设置 → 交互」中切换**点击文件名**行为（`默认应用` 或 `Orca 内`）。
- 在「设置 → 内容」中可切换**隐藏过程文件**、设置对话**卡片展示数**（`3 / 4 / 5 / 6 / 8 / 10 / 不限`，默认 `5`，超出自动折叠），以及管理并恢复单文件精确**已忽略文件**。
- 其余进阶项（`includeArchivedVersions`、`maxCards`、`scanAgySessions`、`extraExcludedGlobs`）可在 Orca 原生插件设置页按需调整，避免右侧栏设置页拥挤。

内置命令：

| 命令 | 说明 |
| --- | --- |
| `打开交付物面板` | 显示右侧栏交付物面板 |
| `刷新交付物列表` | 强制重新扫描当前工作区 |
| `打开首个主交付物` | 打开当前轮次 / 最近轮次的首个主交付物 |

## 设置与安全

### 本地数据访问与隐私声明

- **只读访问 Orca 私有 SQLite 数据库**（用于识别当前激活的顶栏会话）：
  - `profile-state.db`（位于 Orca 配置目录，如 Windows `%APPDATA%\orca\profiles\<profile>\profile-state.db`）：仅只读查询 `profile_state_documents` / `profile_state_document_parts` 中的 `workspaceSession` 状态（`activeTabIdByWorktree`、`activeGroupIdByWorktree`、`tabGroups`、`tabsByWorktree`、`terminalLayoutsByTabId`），用于判断当前工作区激活的顶栏标签及其所属 Agent。
  - `agent-session-domain.db`（位于 Orca 配置目录，如 Windows `%APPDATA%\orca\agent-session-domain.db`）：仅只读查询 `agent_session_records` 的 `record_json`，将活动聊天标签（`orcaSessionId`）映射到原生 provider 会话 ID。
  - 访问方式全部通过 Node.js 内置 `node:sqlite` 的 `{ readOnly: true }`：**严格只读、仅本机、不写入不修改、不上传任何数据**。文件监听 `watchActiveSession` 也只观察这些数据库/WAL 文件的变化，不写入。
  - 以上读取是因为 Orca 目前没有公开 Host API 暴露“当前激活标签/会话”；一旦 Orca 提供公开 Host API，将迁移到该 API 并移除直接数据库读取。
- 本地只读读取各 Agent 的会话记录（含 JSONL/JSON 文本以及 OpenCode `~/.local/share/opencode/*.db` / `%LOCALAPPDATA%\opencode\*.db`、ZCode `~/.zcode/cli/db/*.db` 等 SQLite 会话库，均以 `{ readOnly: true, timeout: 1000 }` 打开）用于分析轮次；只读扫描 Orca 已安装图标主题插件目录（如 `%APPDATA%\orca\plugins\*`）用于匹配文件图标；不会读取或上传账号凭据、密钥或认证文件。
- 不会发起额外网络请求，不会创建自定义 agent 或子代理。
- 本地索引、prefs 语言偏好与解析结果写入 `~/.orca/deliverables-radar/`；聊天卡片 HTML 通过 Orca 的 `chat-scratch` 目录生成。Worker 使用 `<工作区哈希>.json`，MCP / Hook 分别使用 `.mcp.json` / `.hook.json`，原子替换各自索引，不互相覆盖；磁盘图标不作为可信 HTML 使用。
- 插件面板打开/定位文件仅允许当前工作区或当前已扫描交付物列表内的路径（`deliverables.open` 对 `orca` / `system` / `reveal` 模式均执行该限制，并对存在路径执行 `realpath` 校验防止符号链接越界）。

### Agent 总开关与本地配置写入范围

在「设置 → Agent 支持」中，每个 Agent 由**唯一总开关**控制其全部子功能（右侧栏扫描、轮次解析及 Chat 模式卡片配置）：关闭某 Agent 后，不仅会清理插件写入该工具的配置键，也会在对应 Agent 的会话窗口中停用右侧栏展示。常规支持包含 Antigravity、Qoder CLI、OpenCode、OpenCode 2，其余 8 个工具归入「实验性支持（Beta）」折叠区。只有当前 Orca 环境中可用（与 `orca agent installed` 对齐）且对应本地配置目录存在的工具才会开放开关；未安装 CLI 或被 Orca 禁用的工具仅只读显示状态，不会创建配置目录。启用时仅写入 `deliverables-radar` 专属键，写前生成 `*.bak-deliverables` 备份，关闭开关即移除插件专属键并删除插件创建后变空的规则文件。Qoder CN 需检测到可执行的 `qoderclicn` CLI（`~/.qoder-cn/bin`、`~/.qoder-cn/entry` 或 PATH）。

| Agent | 被修改的配置文件 |
| --- | --- |
| Antigravity（需已存在 `~/.gemini/config`、`~/.gemini/antigravity` 或 `~/.gemini/antigravity-cli`） | `~/.gemini/config/hooks.json`（PreInvocation/PostInvocation）、`~/.gemini/config/mcp_config.json`（`mcpServers`）、`~/.gemini/config/rules/deliverables-radar.md` |
| Qoder CLI（需已存在 `~/.qoder`） | `~/.qoder/settings.json`（`hooks.Stop` + `mcpServers`）、`~/.qoder/mcp.json` |
| Qoder CN（需已安装 `qoderclicn` CLI，位于 `~/.qoder-cn/bin`、`~/.qoder-cn/entry` 或 PATH；仅存在 `~/.qoder-cn` 数据目录不算可用） | `~/.qoder-cn/settings.json`（`hooks.Stop` + `mcpServers`）、`~/.qoder-cn/mcp.json` |
| Claude Code（需已存在 `~/.claude` 或 `~/.claude.json`） | `~/.claude/settings.json`（`hooks.Stop`）、`~/.claude.json`（`mcpServers`）、`~/.claude/CLAUDE.md`（标记块） |
| Codex（需已存在 `~/.codex`） | `~/.codex/config.toml`（`[mcp_servers.deliverables-radar]`）、`~/.codex/AGENTS.md`（标记块） |
| CodeBuddy（需已存在 `~/.codebuddy`） | `~/.codebuddy/settings.json`（`mcpServers`） |
| Copilot（需已存在 `~/.copilot`） | `~/.copilot/mcp-config.json`（`mcpServers`）、`~/.copilot/AGENTS.md`（标记块） |
| OpenCode / OpenCode 2（需已存在 `~/.config/opencode`、`~/.local/share/opencode`、`~/.local/share/opencode2` 或 `~/.opencode.json`） | `~/.config/opencode/opencode.json` 或 `~/.opencode.json`（`mcp`）、`~/.config/opencode/AGENTS.md`（标记块） |
| Pi（需已存在 `~/.pi/agent` 或 `~/.pi`） | `~/.pi/agent/mcp.json`（`mcpServers`）、`~/.pi/agent/AGENTS.md`（标记块） |
| OMP（需已存在 `~/.omp/agent` 或 `~/.omp`） | `~/.omp/agent/mcp.json`（`mcpServers`）、`~/.omp/agent/AGENTS.md`（标记块） |
| Grok（需已存在 `~/.grok`） | `~/.grok/config.toml`（`[mcp_servers.deliverables-radar]`） |

> 规则文件中的标记块为 `<!-- deliverables-radar:start -->` … `<!-- deliverables-radar:end -->`；关闭时会精确移除该块，若文件仅包含该块则删除文件。

配置更新先验证全部目标文件，再备份与逐文件原子替换；无效 JSON / 对象结构或 Orca 设置写入失败会中止并回滚。提交前发现外部修改会拒绝更新，回滚时发现外部修改不会覆盖，并明确报告恢复失败。该机制处理运行时异常，不保证断电或进程强制终止时的跨文件原子性。OpenCode / OpenCode 2 在 `prefs.json` 中记录独立所有权，仅最后一个关闭时清理共享配置；完整安装状态要求全部必需项存在。

## 本地开发与验证

```bash
npm ci
npm run typecheck
npm test
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
orca plugin dev load .
node scripts/probe-agents.mjs
node scripts/check-repo.mjs
```

`scripts/probe-agents.mjs` 为只读探测脚本，可查看本机各 agent 的会话目录、格式与解析出的轮次数；`scripts/check-repo.mjs` 用于校验清单、README 资源引用与仓库临时文件。`types/orca-sdk/` 保存 Orca 1.4.314 生成的编译期类型；CI 严格检查产品源码，并运行全部测试（含 Worker 的独立 Host 替身）。原生 `orca plugin test` 另行使用真实 SDK 测试边界；两者均不通过测试启停真实 Agent。

### 仓库结构

```text
src/entries/   运行入口（worker、MCP server、hook bridge）
src/panel/     右侧栏面板 UI、多语言字典（i18n.ts）与 HTML
src/shared/    面板与 worker 共享协议
src/core/      分类、会话解析、卡片生成、Agent 适配与集成写入
src/vendor/    随包打包的 Astryx / Citation 组件
tests/         单元与回归测试
scripts/       探测与仓库检查脚本
docs/          更新记录
assets/        图标、封面与 4 张中英文典型场景截图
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
