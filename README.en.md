# Deliverables Radar

[中文](./README.md) | **English**

![Deliverables Radar: turn-grouped primary deliverables in the Orca sidebar and inline chat cards with process-script filtering](./assets/readme/hero.svg)

[![version 0.1.59](https://img.shields.io/badge/version-0.1.59-2563eb?style=flat-square)](https://github.com/nothingtosayyy/deliverables-radar) [![CI status](https://img.shields.io/github/actions/workflow/status/nothingtosayyy/deliverables-radar/ci.yml?branch=main&style=flat-square)](https://github.com/nothingtosayyy/deliverables-radar/actions/workflows/ci.yml) ![Requires Orca 1.4.276 or newer](https://img.shields.io/badge/Orca-%E2%89%A51.4.276-111827?style=flat-square) ![tests 93 passed](https://img.shields.io/badge/tests-93%20passed-16a34a?style=flat-square) [![MIT license](https://img.shields.io/badge/license-MIT-64748b?style=flat-square)](./LICENSE)

**Deliverables Radar is an Orca plugin** that extracts the real deliverables produced in each conversation turn—documents, spreadsheets, code artifacts, and interactive web previews—into the right-hand **Deliverables** sidebar and compact inline chat cards (`::orca-visual`), while folding helper scripts, draft templates, and temporary files out of the way.

## Key Features

- **Turn-Grouped Tracking**: Groups files by actual transcript turns rather than guessing by mtime. Automatically falls back to **Recent Deliverables** when the active turn has not yet finalized an output.
- **Preserved History**: Deliverables from earlier turns remain accessible under a collapsible **History** section without overwriting each other.
- **Process-Noise Filtering**: Automatically folds `scripts/` helpers, `build_*.py`, `*.tpl.html`, and Office lock files (`~$*.docx`). Disable **Hide process files** under **Settings → Content** anytime to inspect everything.
- **Missing-File Visibility**: Deleted outputs remain visible with strikethrough styling so you never lose track of turn deliverables.
- **8+1 Language Support**: Includes **Follow Orca** plus **简体中文**, **繁體中文**, **English**, **日本語**, **한국어**, **Français**, **Deutsch**, and **Español** across the sidebar panel, status bar, and chat tail cards.
- **100% Local**: Zero external network requests, zero extra model calls, and zero uploads of conversation transcripts or workspace files.

## Real Workflow Screenshots

All 4 screenshots below are rendered directly from the live plugin UI (Astryx components, Orca theme file icons, and `::orca-visual` inline cards) across **Document** and **Code** workflows in both Chinese and English, Dark and Light themes:

### 1. Document Workflow — Chinese (Light Mode)

Highlights the final `.docx` report, interactive architecture HTML preview, and 2x diagram PNG while folding `build_spec_v14.py`, intermediate templates, and `v1` drafts:

![Chinese Document Workflow screenshot in Light Mode showing inline chat card and Deliverables sidebar](./assets/screenshot-doc-zh.png)

### 2. Code Workflow — Chinese (Dark Mode)

Surfaces the TypeScript CLI implementation, API specification doc, and HTML test coverage report while filtering packaging and fixture scripts under `scripts/`:

![Chinese Code Workflow screenshot in Dark Mode showing inline chat card and Deliverables sidebar](./assets/screenshot-code-zh.png)

### 3. Document Workflow — English (Dark Mode)

English UI across sidebar, status bar, and inline turn card with folded helper build scripts:

![English Document Workflow screenshot in Dark Mode showing inline chat card and Deliverables sidebar](./assets/screenshot-doc-en.png)

### 4. Code Workflow — English (Light Mode)

English UI tracking the TypeScript CLI entrypoint, API reference docs, and interactive test coverage report while folding `scripts/` helpers into **Other Files**:

![English Code Workflow screenshot in Light Mode showing TypeScript CLI, API docs, and coverage report](./assets/screenshot-code-en.png)

## Supported Agents

Orca agents run in two distinct modes: **Chat mode** (sidebar tracking + end-of-reply `::orca-visual` cards) and **Terminal mode** (sidebar tracking and turn parsing; terminal tabs do not render inline chat visuals):

| Support Tier | Agents | Capabilities |
| --- | --- | --- |
| **Core Support** | Antigravity | Orca Chat mode + sidebar deliverables + end-of-reply cards |
| **Core Support** | Qoder CLI | Orca Terminal mode + sidebar deliverables & turn parsing |
| **Core Support** | OpenCode, OpenCode 2 | Orca Chat mode + sidebar deliverables (v1/v2 SQLite live-verified) + end-of-reply cards |
| **Experimental (Beta)** | Claude Code, Codex, Qoder CN, CodeBuddy, Pi, OMP, Copilot, Grok | Sidebar deliverables + end-of-reply cards (Orca Chat mode) |

> Note: Experimental tools are in Beta; minor integration differences may occur and only affect deliverable detection and display efficiency. Under **Settings → Agent Support**, each agent is controlled by a single master switch: enabling tracks turn deliverables in the sidebar and configures end-of-reply cards on Chat-capable agents; disabling turns off the sidebar inside that agent's sessions and removes plugin-managed config entries. Switches are enabled only for tools installed and active in Orca; unavailable agents are shown read-only without writing to disk.

## How It Works

![Workflow: session discovery -> turn grouping -> sidebar and chat cards](./assets/readme/workflow.svg)

1. **Discover Sessions**: Locates native transcripts per agent (Claude JSONL, Codex rollout/zstd, OpenCode v1/v2 SQLite, Pi JSONL, Copilot event streams, Qoder JSONL, etc.) while skipping synthetic hook turns and sidechain subagent logs.
2. **Group by Turn**: Attributes tool writes, command outputs (including valid deliverables created outside Bot workspace dirs), and files created within each turn window to the matching turn.
3. **Classify & Rank**: Ranks primary deliverables by prompt intent (`doc_report`, `diagram_visual`, `spreadsheet_data`, `code_script`, `general`) while filtering helper scripts and Bot internal config/journal files (`bot.json`, `memory/journal/**`).
4. **Dual Presentation**: Pushes snapshots to the Orca Deliverables sidebar and status bar, while the hook bridge or `deliverables_summarize` MCP tool emits inline `::orca-visual` cards.

## Installation & Usage

```bash
git clone https://github.com/nothingtosayyy/deliverables-radar.git
cd deliverables-radar
orca plugin dev load .
```

Or install directly via Orca:

```bash
orca plugin install https://github.com/nothingtosayyy/deliverables-radar.git
```

Open **Deliverables** from Orca's right sidebar (or click the status bar item / run **打开交付物面板**):

- Use **Settings → Agent Support** to toggle individual agents with a single master switch (creates `*.bak-deliverables` backups before editing existing configs).
- Under **Settings → Appearance**, configure **Theme** (`Follow Orca`, `Light`, `Dark`), **Card size** (`Small`, `Medium`, `Large`), and **Language** (`Follow Orca` or any of the 8 built-in languages).
- Under **Settings → Interaction**, choose whether clicking a filename opens in the default system app or inside Orca.
- Under **Settings → Content**, toggle **Hide process files**, set **Card limit** (`3 / 4 / 5 / 6 / 8 / 10 / Unlimited`, default `5`, extra items fold inside the card), and restore exact-file **Ignored files**.
- Advanced options (`includeArchivedVersions`, `maxCards`, `scanAgySessions`, `extraExcludedGlobs`) are kept in Orca's native plugin Settings page to keep the sidebar concise.

## Settings, Privacy & Security

### Local Data Access Disclosure

- **Read-only access to Orca internal SQLite databases** (used solely to identify the active top-bar session):
  - `profile-state.db` (e.g., `%APPDATA%\orca\profiles\<profile>\profile-state.db` on Windows): read-only queries on `profile_state_documents` / `profile_state_document_parts` (`workspaceSession` keys: `activeTabIdByWorktree`, `activeGroupIdByWorktree`, `tabGroups`, `tabsByWorktree`, `terminalLayoutsByTabId`) to determine the focused workspace tab and its agent.
  - `agent-session-domain.db` (e.g., `%APPDATA%\orca\agent-session-domain.db`): read-only query of `agent_session_records.record_json` to map the active `orcaSessionId` to its native provider session ID.
  - All reads use Node.js built-in `node:sqlite` with `{ readOnly: true }`: strictly local, strictly read-only, never modified, and never uploaded. `watchActiveSession` only watches file changes on these DB/WAL files.
  - Used because Orca does not yet expose a public Host API for the active tab/session; once a public Host API is available, this plugin will migrate to it and remove direct DB reads.
- Reads local agent transcripts purely to parse deliverable turns (including JSONL/JSON logs and read-only SQLite databases for OpenCode `~/.local/share/opencode/*.db` / `%LOCALAPPDATA%\opencode\*.db` and ZCode `~/.zcode/cli/db/*.db` opened with `{ readOnly: true, timeout: 1000 }`), plus read-only inspection of installed Orca icon-theme plugins (e.g., `%APPDATA%\orca\plugins\*`) for file icons; never reads or transmits credentials, tokens, or auth files.
- Local index caches and `prefs.json` are stored under `~/.orca/deliverables-radar/`; inline card HTML files are written inside Orca's `chat-scratch` directory. Worker uses `<workspace-hash>.json`; MCP and Hook use `.mcp.json` and `.hook.json`. Each index is replaced atomically without overwriting another writer's data; persisted icons are never trusted as HTML.
- `deliverables.open` enforces workspace / scanned-deliverables path boundaries across `orca`, `system`, and `reveal` modes (including `realpath` checks to block symlink/junction escapes).

### Modified Config Files per Agent

Enabling an agent only writes `deliverables-radar` keys (creating `*.bak-deliverables` backups first), and disabling removes only those keys and deletes plugin-created rule files that become empty. Switches require both Orca availability (`orca agent installed`) and an existing local config directory (`Qoder CN` additionally requires the `qoderclicn` CLI executable).

| Agent | Modified Config Files |
| --- | --- |
| Antigravity (requires `~/.gemini/config`, `~/.gemini/antigravity`, or `~/.gemini/antigravity-cli`) | `~/.gemini/config/hooks.json` (`PreInvocation`/`PostInvocation`), `~/.gemini/config/mcp_config.json` (`mcpServers`), `~/.gemini/config/rules/deliverables-radar.md` |
| Qoder CLI (requires `~/.qoder`) | `~/.qoder/settings.json` (`hooks.Stop` + `mcpServers`), `~/.qoder/mcp.json` |
| Qoder CN (requires `qoderclicn` CLI on PATH or `~/.qoder-cn/bin` / `~/.qoder-cn/entry`) | `~/.qoder-cn/settings.json` (`hooks.Stop` + `mcpServers`), `~/.qoder-cn/mcp.json` |
| Claude Code (requires `~/.claude` or `~/.claude.json`) | `~/.claude/settings.json` (`hooks.Stop`), `~/.claude.json` (`mcpServers`), `~/.claude/CLAUDE.md` (marked block) |
| Codex (requires `~/.codex`) | `~/.codex/config.toml` (`[mcp_servers.deliverables-radar]`), `~/.codex/AGENTS.md` (marked block) |
| CodeBuddy (requires `~/.codebuddy`) | `~/.codebuddy/settings.json` (`mcpServers`) |
| Copilot (requires `~/.copilot`) | `~/.copilot/mcp-config.json` (`mcpServers`), `~/.copilot/AGENTS.md` (marked block) |
| OpenCode / OpenCode 2 (requires `~/.config/opencode`, `~/.local/share/opencode`, `~/.local/share/opencode2`, or `~/.opencode.json`) | `~/.config/opencode/opencode.json` or `~/.opencode.json` (`mcp`), `~/.config/opencode/AGENTS.md` (marked block) |
| Pi (requires `~/.pi/agent` or `~/.pi`) | `~/.pi/agent/mcp.json` (`mcpServers`), `~/.pi/agent/AGENTS.md` (marked block) |
| OMP (requires `~/.omp/agent` or `~/.omp`) | `~/.omp/agent/mcp.json` (`mcpServers`), `~/.omp/agent/AGENTS.md` (marked block) |
| Grok (requires `~/.grok`) | `~/.grok/config.toml` (`[mcp_servers.deliverables-radar]`) |

Configuration changes validate all target files before backup and per-file atomic replacement. Invalid JSON/object shapes or a failed Orca settings write abort and roll back. External changes before commit are rejected; rollback refuses to overwrite external edits and reports incomplete recovery. This handles runtime exceptions, not crash-atomic multi-file updates. OpenCode / OpenCode 2 keep independent ownership in `prefs.json`; shared configuration is removed only when the last owner disables. Installed status requires every necessary entry.

## Development & Verification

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

`types/orca-sdk/` contains compiler-only declarations generated by Orca 1.4.314. CI strictly checks product source and runs all tests, including Worker tests with a standalone Host fixture. Native `orca plugin test` separately uses the real SDK testing boundary. Neither test runner toggles real Agent configurations.

## License

MIT License. UI components are built with [Meta Astryx](https://github.com/meta/astryx) (`@astryxdesign/core`, MIT) and React / ReactDOM (MIT). See [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
