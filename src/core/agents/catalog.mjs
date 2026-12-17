// Coverage catalog for every agent kind Orca currently launches.
// `level` is the target support level documented in the rollout plan:
// L2 = real turn transcript + chat-tail card, L1 = real turn transcript only, L0 = workspace scan fallback.
export const AGENT_CATALOG = [
  { id: 'antigravity', label: 'Antigravity', level: 'L2', card: 'hook+mcp', kind: 'antigravity', searchRoots: [] },
  { id: 'qoder', label: 'Qoder CLI', level: 'L2', card: 'hook+mcp', kind: 'jsonl', format: 'claude-jsonl', searchRoots: [] },
  {
    id: 'qoder-cn',
    label: 'Qoder CN',
    level: 'L2',
    card: 'hook+mcp',
    kind: 'jsonl',
    format: 'claude-jsonl',
    searchRoots: ['.qoder-cn/projects']
  },
  {
    id: 'claude',
    label: 'Claude Code',
    level: 'L2',
    card: 'hook+mcp',
    kind: 'jsonl',
    format: 'claude-jsonl',
    searchRoots: ['.claude/projects']
  },
  { id: 'amp', label: 'Amp', level: 'L1', card: 'none', kind: 'jsonl', format: 'auto', searchRoots: ['.local/share/amp/threads', '.amp/threads'], extraRoots: [{ rel: '.local/share/amp/threads', kind: 'json', format: 'auto' }, { rel: '.amp/threads', kind: 'json', format: 'auto' }] },
  {
    id: 'command-code',
    label: 'Command Code',
    level: 'L1',
    card: 'none',
    kind: 'jsonl',
    format: 'auto',
    searchRoots: ['.commandcode/projects', '.command-code/projects']
  },
  {
    id: 'codebuddy',
    label: 'CodeBuddy',
    level: 'L2',
    card: 'hook+mcp',
    kind: 'jsonl',
    format: 'claude-jsonl',
    searchRoots: ['.codebuddy/projects']
  },
  {
    id: 'codex',
    label: 'Codex',
    level: 'L2',
    card: 'mcp',
    kind: 'jsonl',
    format: 'codex-rollout',
    zst: true,
    searchRoots: ['.codex/sessions', '.codex/archived_sessions']
  },
  {
    id: 'gemini',
    label: 'Gemini CLI',
    level: 'L2',
    card: 'mcp',
    kind: 'json',
    format: 'gemini-json',
    searchRoots: ['.gemini/tmp']
  },
  {
    id: 'qwen-code',
    label: 'Qwen Code',
    level: 'L1',
    card: 'none',
    kind: 'jsonl',
    format: 'auto',
    searchRoots: ['.qwen/projects', '.qwen-code/projects'],
    extraRoots: [
      { rel: '.qwen/tmp', kind: 'json', format: 'gemini-json' },
      { rel: '.qwen-code/tmp', kind: 'json', format: 'gemini-json' }
    ]
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    level: 'L2',
    card: 'mcp',
    kind: 'sqlite',
    format: 'opencode-sqlite',
    searchRoots: []
  },
  {
    id: 'opencode2',
    label: 'OpenCode 2',
    level: 'L2',
    card: 'mcp',
    kind: 'sqlite',
    format: 'opencode-sqlite',
    searchRoots: []
  },
  {
    id: 'pi',
    label: 'Pi',
    level: 'L1',
    card: 'mcp',
    kind: 'jsonl',
    format: 'pi-jsonl',
    searchRoots: ['.pi/agent/sessions', '.pi/sessions']
  },
  {
    id: 'mimo-code',
    label: 'MiMo Code',
    level: 'L1',
    card: 'none',
    kind: 'jsonl',
    format: 'auto',
    searchRoots: ['.mimo/projects', '.mimo-code/projects', '.mimo/sessions', '.mimo-code/sessions']
  },
  {
    id: 'droid',
    label: 'Droid',
    level: 'L1',
    card: 'none',
    kind: 'jsonl',
    format: 'auto',
    searchRoots: ['.factory/sessions', '.droid/sessions']
  },
  {
    id: 'grok',
    label: 'Grok',
    level: 'L1',
    card: 'mcp',
    kind: 'jsonl',
    format: 'auto',
    searchRoots: ['.grok/sessions', '.grok-cli/sessions']
  },
  {
    id: 'devin',
    label: 'Devin',
    level: 'L0',
    card: 'none',
    kind: 'jsonl',
    format: 'auto',
    searchRoots: ['.devin/sessions', '.config/devin/sessions']
  },
  {
    id: 'omp',
    label: 'OMP',
    level: 'L1',
    card: 'mcp',
    kind: 'jsonl',
    format: 'pi-jsonl',
    searchRoots: ['.omp/agent/sessions', '.oh-my-pi/agent/sessions']
  },
  {
    id: 'prime-agent',
    label: 'Prime Agent',
    level: 'L1',
    card: 'mcp',
    kind: 'jsonl',
    format: 'pi-jsonl',
    searchRoots: ['.prime/agent/sessions', '.prime-agent/agent/sessions', '.prime/sessions']
  },
  {
    id: 'copilot',
    label: 'Copilot',
    level: 'L1',
    card: 'mcp',
    kind: 'jsonl',
    format: 'copilot-events',
    searchRoots: ['.copilot/session-state', '.copilot/history-session-state', '.copilot']
  },
  {
    id: 'cursor',
    label: 'Cursor',
    level: 'L1',
    card: 'none',
    kind: 'jsonl',
    format: 'auto',
    searchRoots: ['.cursor/projects', '.cursor/chats', '.cursor']
  },
  {
    id: 'kimi',
    label: 'Kimi',
    level: 'L1',
    card: 'none',
    kind: 'jsonl',
    format: 'auto',
    searchRoots: ['.kimi/projects', '.kimi/sessions', '.kimi']
  },
  {
    id: 'muse',
    label: 'Muse',
    level: 'L1',
    card: 'none',
    kind: 'jsonl',
    format: 'auto',
    searchRoots: ['.muse/sessions', '.muse']
  },
  {
    id: 'zcode',
    label: 'ZCode',
    level: 'L2',
    card: 'mcp',
    kind: 'sqlite',
    format: 'opencode-sqlite',
    searchRoots: []
  },
  {
    id: 'dsh',
    label: 'DSH',
    level: 'L1',
    card: 'none',
    kind: 'jsonl',
    format: 'dsh-events',
    zst: true,
    searchRoots: ['.dsh/sessions']
  },
  {
    id: 'jcode',
    label: 'JCode',
    level: 'L1',
    card: 'none',
    kind: 'jsonl',
    format: 'auto',
    searchRoots: ['.jcode/sessions', '.jcode']
  },
  {
    id: 'kiro',
    label: 'Kiro',
    level: 'L1',
    card: 'none',
    kind: 'jsonl',
    format: 'auto',
    searchRoots: ['.kiro/sessions', '.kiro/storage', '.kiro']
  },
  {
    id: 'hermes',
    label: 'Hermes',
    level: 'L1',
    card: 'none',
    kind: 'jsonl',
    format: 'auto',
    searchRoots: ['.hermes/sessions', '.hermes']
  }
]

export const AGENT_IDS = AGENT_CATALOG.map((a) => a.id)
