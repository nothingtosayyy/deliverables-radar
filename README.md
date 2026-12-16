# Deliverables Radar for Orca

**Deliverables Radar** solves the post-task "where is my actual deliverable?" problem in AI coding & document workflows.

Instead of hunting through scattered filenames, helper scripts (`build_v14.py`, `*.tpl.html`), temp lock files (`~$*.docx`), or dozens of internal source modules inside a long agent response, Deliverables Radar automatically:

1. **Shows primary deliverables by default** — hides process scripts, temp files, reference materials, and internal multi-file module clutter until you explicitly enable **"其他文件 / Show Other Files"** in **设置 / Settings**.
2. **Ranks deliverables by user intent & relevance** — detects whether your turn targeted a report (`.docx` / `.pdf` / `.md`), architecture visual (`.html` / `.png` / `.svg`), spreadsheet (`.xlsx` / `.csv`), or code manifest/project output, and puts the primary deliverable first.
3. **Matches Orca's native workflow & file theme icons**:
   - Click any **filename** to open it with your **OS default app** (with a dismissible first-time user guide and visible read-only setting in **设置**).
   - One-click **Orca内打开**, **打开文件夹**, and **复制路径** actions, plus inline SVG file logos resolved directly from your installed Orca icon theme.
   - Built with [Meta Astryx](https://github.com/meta/astryx.git) React UI components (`@astryxdesign/core` + `@astryxdesign/theme-neutral`), full-width page tabs (**交付物** / **设置**), generous multi-line filename spacing, and switchable language (**Auto** / **简体中文** / **English**).
4. **Delivers in two synchronized surfaces**:
   - **Orca Sidebar Panel & Status Bar** (`交付物`): live file cards per active workspace.
   - **Chat-Tail Inline Card via Bundled MCP (`deliverables_summarize`) & Optional Antigravity Hook**: prepares a local `::orca-visual` HTML card for the end of chat replies (opt-in inside **设置**, safely updates `~/.gemini/config/hooks.json` with backup and one-click removal).

## Zero Extra Model Cost & Compliance

- All file discovery, filtering, ranking, and card HTML rendering run **100% locally** in Node.js with **zero external network requests** and **zero extra LLM calls**.
- Does not create custom agents (`--agent` / `.agents/agents/*`) or subagents, and never touches account credentials.

## Open Source Notices

UI components are powered by [Meta Astryx](https://github.com/meta/astryx.git) (`@astryxdesign/core` and `@astryxdesign/theme-neutral`, MIT License) and React / ReactDOM (MIT License). See [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

## Local Development & Verification

```bash
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
orca plugin dev load .
```

## Publishing to the Orca Plugin Marketplace

1. Create a GitHub repository (for example `<owner>/deliverables-radar`) and push this folder as the repo root (`orca-plugin.json` at top level).
2. Ensure checks pass:
   ```bash
   orca plugin validate . --json
   orca plugin test . --json
   orca plugin check . --json
   ```
3. Commit, tag the release matching `version` in `orca-plugin.json`, and add the `orca-plugin` topic:
   ```bash
   git tag -a v0.1.1 -m v0.1.1
   git push origin main --tags
   gh repo edit <owner>/deliverables-radar --add-topic orca-plugin
   ```
4. Check listing status at `https://www.onorca.dev/plugins/<owner>/deliverables-radar`.
5. (Optional) To submit to `stablyai/orca-community-plugins`, generate the catalog release block with:
   ```bash
   orca plugin release-entry . --json
   ```
