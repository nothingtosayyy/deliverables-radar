# Deliverables Radar — 开发与上架合规规则

以下规则来自 Orca 社区插件目录审查（Issue #1），对所有后续开发强制生效：

1. **本地数据访问透明披露**
   - 任何对 Orca 内部文件/数据库、其他工具配置或会话记录的读取，必须在 `README.md` 中明确列出：读取哪些文件/数据库、为什么需要、是否只读、是否本地完成，以及是否计划迁移到公开 Host API。
   - 当前明确的只读 Orca 数据库访问：`profile-state.db`（`workspaceSession` 状态分片）与 `agent-session-domain.db`（`agent_session_records`），仅通过 `node:sqlite` 的 `{ readOnly: true }` 读取，用于将顶栏活动标签映射到 provider 会话；禁止写入或上传。
2. **对话集成开关的真实作用域**
   - 设置页开关说明、关于页与 `README.md` 必须准确反映实际已实现的解析/集成能力，并与 Orca 当前 Agent 列表保持同步；禁止声称未实现的能力，禁止把“已登记/目录探测”表述为“已全部适配/已支持”。新增 Agent 集成时必须同步更新三处。
   - 设置页按 Orca 可用性（与 `orca agent installed` 对齐）开放开关：未安装 CLI 或被 Orca 禁用的 Agent 仅只读展示状态、不提供可切换开关且不写入磁盘；禁止仅凭配置/数据目录存在判定 Agent 可用（例如 Qoder CN 还需存在可执行的 `qoderclicn` CLI）。常规集成为 Antigravity、Qoder CLI、OpenCode、OpenCode 2，其余折叠在实验性集成中；状态表与 README/关于页必须一致。
   - 只允许写入本机实际存在的 Agent/工具目录：禁止为未安装的 Antigravity（`~/.gemini/config` 等）或 Qoder（`~/.qoder`）等工具创建配置目录。
   - 所有写入必须只操作插件自己的键、写前备份 `*.bak-deliverables`，关闭开关时移除自己的键，并删除插件创建后变空的规则文件（例如 `AGENTS.md` / `CLAUDE.md` 中仅剩插件标记块时）。
3. **文件操作边界**
   - `deliverables.open` 的 `system` / `reveal` 模式仅允许当前工作区或当前已扫描交付物列表内的文件，禁止借助面板请求打开任意本地路径。
4. **不可信内容清理**
   - 任何来自外部图标主题/文件并传给 `dangerouslySetInnerHTML` 的 SVG 必须清理 `<script>`、`<foreignObject>`、`on*` 事件属性与 `javascript:` 链接。
5. **每次产品改动**
   - 递增 patch 版本（`orca-plugin.json`、`src/panel/panel-ui.ts`、`src/entries/mcp-server.mjs`、`README.md`、`README.en.md`、`assets/readme/hero.svg`）。
   - 更新 `docs/更新记录.md`。
   - 运行 `npm run typecheck`、`npm test`、`orca plugin check . --json`、`orca plugin test . --json`、`node scripts/check-repo.mjs`。
   - 新增/修改配置写入器、权限边界或 SVG/DOM 渲染逻辑时补充对应回归测试。
6. **UI 命名与文案规范（长期强制）**
   - **标题简短**：设置项/按钮名称只用短名词或动宾短语（**中文 2–6 字、英文 1–3 词**），禁止把说明或实现细节塞进名称（例：用「卡片展示数」而非「对话卡片直接展示上限」，用「隐藏过程文件」而非「过滤过程交付物」）。
   - **描述精炼**：单句 **≤20 个汉字**，只说明「改动后的结果」；不重复标题、不堆括号解释、不出现内部字段名（如 `extraExcludedGlobs`、`prefs.json`）。
   - **选项对称**：使用直觉词（`小 / 中 / 大`、`3 / 5 / 8 / 不限`、`默认应用 / Orca 内`），不加冗余括号修饰（避免「小（紧凑）」这类双写）。
   - **分类克制**：设置页按用户心智合并为 `外观 / 交互 / 内容 / Agent 支持 / 其他`，同一维度多项合并进同一卡片，禁止单设置独占分区；已有打磨好的模块非必要不硬改。
   - **顶栏干净**：面板主标题固定为产品名 `Deliverables Radar`，不叠加总计数徽标；数量徽标仅用于具体分组头（如当前/历史/已忽略）。
   - **写前自检**：① 去掉括号还能读懂吗？② 中文标题超过 6 个字了吗？③ 这句话是给用户看还是给开发者看？
