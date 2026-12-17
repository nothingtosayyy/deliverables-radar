import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const MCP_SERVER_KEY = 'deliverables-radar'
export const ADDITIONAL_AGENT_IDS = [
  'claude',
  'codex',
  'gemini',
  'qwen-code',
  'codebuddy',
  'kiro',
  'cursor',
  'copilot',
  'opencode',
  'opencode2',
  'pi',
  'omp',
  'prime-agent',
  'zcode',
  'droid',
  'grok',
  'amp',
  'qoder-cn'
]
const RULE_START = '<!-- deliverables-radar:start -->'
const RULE_END = '<!-- deliverables-radar:end -->'
const RULE_TEXT = [
  'When your turn creates or updates user-facing deliverables (documents, reports, spreadsheets, diagrams, HTML previews, exported images, or requested code artifacts):',
  '1. Call the MCP tool `deliverables_summarize` once at the end of the turn (passing `workspacePath`, `userGoal`, and concise `summaryNotes` for key files).',
  '2. If the tool returns a `::orca-visual{...}` line, include that exact line at the very bottom of your final reply (outside code blocks) so the user gets clickable deliverable cards.',
  '3. Never spawn subagents just to summarize deliverables.'
].join('\n')

function nodeSpec() {
  const isNodeBinary = path.basename(process.execPath).toLowerCase().startsWith('node')
  return { bin: isNodeBinary ? process.execPath : 'node', isNodeBinary }
}

function shellCommandFor(pluginRoot, scriptName) {
  const script = path.join(pluginRoot, 'src', 'entries', scriptName)
  const { bin, isNodeBinary } = nodeSpec()
  const nodeBin = isNodeBinary ? `"${bin}"` : 'node'
  return `${nodeBin} "${script}"`
}

function readJsonFile(file, label) {
  if (!fs.existsSync(file)) return { exists: false, obj: {} }
  const raw = fs.readFileSync(file, 'utf8')
  if (!raw.trim()) return { exists: true, raw, obj: {} }
  try {
    return { exists: true, raw, obj: JSON.parse(raw) }
  } catch {
    throw new Error(`Existing ${label} is invalid JSON; aborting safe merge.`)
  }
}

function writeTextWithBackup(file, content, existed) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  if (existed && fs.existsSync(file)) {
    fs.writeFileSync(`${file}.bak-deliverables`, fs.readFileSync(file, 'utf8'), 'utf8')
  }
  fs.writeFileSync(file, content, 'utf8')
}

function upsertJsonMcpServer(file, label, enable, entry) {
  if (!enable && !fs.existsSync(file)) return
  const { exists, raw, obj } = readJsonFile(file, label)
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return
  if (!obj.mcpServers || typeof obj.mcpServers !== 'object' || Array.isArray(obj.mcpServers)) obj.mcpServers = {}
  if (enable) obj.mcpServers[MCP_SERVER_KEY] = entry
  else delete obj.mcpServers[MCP_SERVER_KEY]
  writeTextWithBackup(file, `${JSON.stringify(obj, null, 2)}\n`, exists || Boolean(raw))
}

function upsertOpenCodeMcp(file, label, enable, bin, script) {
  if (!enable && !fs.existsSync(file)) return
  const { exists, raw, obj } = readJsonFile(file, label)
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return
  if (!obj.mcp || typeof obj.mcp !== 'object' || Array.isArray(obj.mcp)) obj.mcp = {}
  if (enable) {
    obj.mcp[MCP_SERVER_KEY] = { type: 'local', command: [bin, script], enabled: true }
  } else {
    delete obj.mcp[MCP_SERVER_KEY]
  }
  writeTextWithBackup(file, `${JSON.stringify(obj, null, 2)}\n`, exists || Boolean(raw))
}

function upsertZcodeMcp(file, label, enable, bin, script) {
  if (!enable && !fs.existsSync(file)) return
  const { exists, raw, obj } = readJsonFile(file, label)
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return
  if (!obj.mcp || typeof obj.mcp !== 'object' || Array.isArray(obj.mcp)) obj.mcp = {}
  if (!obj.mcp.servers || typeof obj.mcp.servers !== 'object' || Array.isArray(obj.mcp.servers)) {
    obj.mcp.servers = {}
  }
  if (enable) {
    obj.mcp.servers[MCP_SERVER_KEY] = { type: 'local', command: [bin, script] }
  } else {
    delete obj.mcp.servers[MCP_SERVER_KEY]
  }
  writeTextWithBackup(file, `${JSON.stringify(obj, null, 2)}\n`, exists || Boolean(raw))
}

function upsertAmpMcp(file, label, enable, entry) {
  if (!enable && !fs.existsSync(file)) return
  const { exists, raw, obj } = readJsonFile(file, label)
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return
  const key = 'amp.mcpServers'
  if (!obj[key] || typeof obj[key] !== 'object' || Array.isArray(obj[key])) obj[key] = {}
  if (enable) obj[key][MCP_SERVER_KEY] = entry
  else delete obj[key][MCP_SERVER_KEY]
  writeTextWithBackup(file, `${JSON.stringify(obj, null, 2)}\n`, exists || Boolean(raw))
}

function hasZcodeMcp(file) {
  try {
    if (!fs.existsSync(file)) return false
    const obj = JSON.parse(fs.readFileSync(file, 'utf8'))
    return Boolean(obj?.mcp?.servers?.[MCP_SERVER_KEY])
  } catch {
    return false
  }
}

function hasAmpMcp(file) {
  try {
    if (!fs.existsSync(file)) return false
    const obj = JSON.parse(fs.readFileSync(file, 'utf8'))
    return Boolean(obj?.['amp.mcpServers']?.[MCP_SERVER_KEY])
  } catch {
    return false
  }
}

function upsertCodexToml(file, enable, bin, script) {
  if (!enable && !fs.existsSync(file)) return
  const existed = fs.existsSync(file)
  let text = existed ? fs.readFileSync(file, 'utf8') : ''
  const header = `[mcp_servers.${MCP_SERVER_KEY}]`
  const sectionRe = /(?:^|\r?\n)\[mcp_servers\.deliverables-radar\]\r?\n[\s\S]*?(?=\r?\n\[[^\]\r\n]+\]|$)/
  text = text.replace(sectionRe, '').replace(/\s+$/, '')
  if (enable) {
    const section = [
      header,
      `command = ${JSON.stringify(bin)}`,
      `args = [${JSON.stringify(script)}]`,
      'startup_timeout_sec = 20'
    ].join('\n')
    text = `${text ? `${text}\n\n` : ''}${section}\n`
  } else if (text) {
    text = `${text}\n`
  }
  if (!enable && !existed) return
  writeTextWithBackup(file, text, existed)
}

function isOurHook(hook) {
  return Boolean(
    hook && typeof hook === 'object' && typeof hook.command === 'string' && hook.command.includes('qoder-hook-bridge.mjs')
  )
}

function hasOurStopHook(settingsPath) {
  try {
    if (!fs.existsSync(settingsPath)) return false
    const obj = JSON.parse(fs.readFileSync(settingsPath, 'utf8'))
    const stop = obj?.hooks?.Stop
    return Array.isArray(stop) && stop.some((g) => Array.isArray(g?.hooks) && g.hooks.some(isOurHook))
  } catch {
    return false
  }
}

function upsertStopHook(file, label, enable, command) {
  if (!enable && !fs.existsSync(file)) return
  const { exists, raw, obj } = readJsonFile(file, label)
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return
  if (!obj.hooks || typeof obj.hooks !== 'object' || Array.isArray(obj.hooks)) obj.hooks = {}
  const stopList = Array.isArray(obj.hooks.Stop) ? obj.hooks.Stop : []
  const stripped = stopList
    .map((group) => {
      if (!group || typeof group !== 'object' || !Array.isArray(group.hooks)) return group
      const remaining = group.hooks.filter((hk) => !isOurHook(hk))
      if (remaining.length === group.hooks.length) return group
      return remaining.length > 0 ? { ...group, hooks: remaining } : null
    })
    .filter(Boolean)
  if (enable) stripped.push({ hooks: [{ type: 'command', command, timeout: 10 }] })
  if (stripped.length > 0) obj.hooks.Stop = stripped
  else delete obj.hooks.Stop
  writeTextWithBackup(file, `${JSON.stringify(obj, null, 2)}\n`, exists || Boolean(raw))
}

function hasRuleBlock(file) {
  try {
    return fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes(RULE_START)
  } catch {
    return false
  }
}

function upsertRuleBlock(file, enable, content = RULE_TEXT) {
  if (!enable && !fs.existsSync(file)) return
  const existed = fs.existsSync(file)
  let text = existed ? fs.readFileSync(file, 'utf8') : ''
  const blockRe = /\r?\n?<!-- deliverables-radar:start -->[\s\S]*?<!-- deliverables-radar:end -->\r?\n?/g
  text = text.replace(blockRe, '').replace(/\s+$/, '')
  if (enable) {
    text = `${text ? `${text}\n\n` : ''}${RULE_START}\n${content}\n${RULE_END}\n`
    writeTextWithBackup(file, text, existed)
    return
  }
  if (!text) {
    try {
      if (fs.existsSync(file)) fs.unlinkSync(file)
    } catch {
      // ignore delete failures
    }
    return
  }
  writeTextWithBackup(file, `${text}\n`, existed)
}

function hasMcpJsonProperty(file, serversKey) {
  try {
    if (!fs.existsSync(file)) return false
    const obj = JSON.parse(fs.readFileSync(file, 'utf8'))
    return Boolean(obj?.[serversKey]?.[MCP_SERVER_KEY] || obj?.mcpServers?.[MCP_SERVER_KEY] || obj?.mcp?.[MCP_SERVER_KEY])
  } catch {
    return false
  }
}

function hasCodexSection(file) {
  try {
    if (!fs.existsSync(file)) return false
    return /^\[mcp_servers\.deliverables-radar\]/m.test(fs.readFileSync(file, 'utf8'))
  } catch {
    return false
  }
}

function existsAny(home, rels) {
  return rels.some((rel) => fs.existsSync(path.join(home, rel)))
}

const QODER_CN_BIN_NAMES =
  process.platform === 'win32'
    ? new Set(['qoderclicn', 'qoderclicn.exe', 'qoderclicn.cmd', 'qoderclicn.bat'])
    : new Set(['qoderclicn'])

function dirHasQoderCnCli(dir, recurse = false) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return false
  }
  for (const entry of entries) {
    if (entry.isFile() && QODER_CN_BIN_NAMES.has(entry.name.toLowerCase())) return true
    if (recurse && entry.isDirectory() && dirHasQoderCnCli(path.join(dir, entry.name), false)) return true
  }
  return false
}

export function isQoderCnCliPresent(home = os.homedir()) {
  const configDir = process.env.QODERCN_CONFIG_DIR?.trim() || path.join(home, '.qoder-cn')
  // Mirrors Orca's qoder-cn agent installDirectories: data dir alone is not enough.
  const installDirs =
    process.platform === 'win32'
      ? [path.join(configDir, 'bin'), path.join(configDir, 'entry')]
      : [path.join(home, '.local', 'bin'), path.join(configDir, 'bin'), path.join(configDir, 'entry')]
  if (installDirs.some((dir) => dirHasQoderCnCli(dir, true))) return true
  const pathDirs = String(process.env.PATH || '')
    .split(path.delimiter)
    .filter(Boolean)
  return pathDirs.some((dir) => dirHasQoderCnCli(dir))
}

/**
 * Agent integrations beyond Antigravity/Qoder (which keep their dedicated installers).
 * Each entry is only touched when that agent is present on the machine.
 */
function additionalTargets(pluginRoot) {
  const scriptName = 'qoder-hook-bridge.mjs'
  const hookCommand = () => shellCommandFor(pluginRoot, scriptName)
  const mcpScript = path.join(pluginRoot, 'src', 'entries', 'mcp-server.mjs')
  const { bin } = nodeSpec()
  return [
    {
      id: 'claude',
      present: (home) => existsAny(home, ['.claude', '.claude.json']),
      statuses: (home) => [
        hasOurStopHook(path.join(home, '.claude', 'settings.json')),
        hasMcpJsonProperty(path.join(home, '.claude.json'), 'mcpServers'),
        hasRuleBlock(path.join(home, '.claude', 'CLAUDE.md'))
      ],
      apply: (home, enable) => {
        upsertStopHook(path.join(home, '.claude', 'settings.json'), '~/.claude/settings.json', enable, hookCommand())
        upsertJsonMcpServer(path.join(home, '.claude.json'), '~/.claude.json', enable, {
          command: bin,
          args: [mcpScript]
        })
        upsertRuleBlock(path.join(home, '.claude', 'CLAUDE.md'), enable)
      }
    },
    {
      id: 'codex',
      present: (home) => existsAny(home, ['.codex']),
      statuses: (home) => [
        hasCodexSection(path.join(home, '.codex', 'config.toml')),
        hasRuleBlock(path.join(home, '.codex', 'AGENTS.md'))
      ],
      apply: (home, enable) => {
        upsertCodexToml(path.join(home, '.codex', 'config.toml'), enable, bin, mcpScript)
        upsertRuleBlock(path.join(home, '.codex', 'AGENTS.md'), enable)
      }
    },
    {
      id: 'gemini',
      present: (home) => existsAny(home, ['.gemini/settings.json', '.gemini/tmp']),
      statuses: (home) => [
        hasMcpJsonProperty(path.join(home, '.gemini', 'settings.json'), 'mcpServers'),
        hasRuleBlock(path.join(home, '.gemini', 'GEMINI.md'))
      ],
      apply: (home, enable) => {
        upsertJsonMcpServer(path.join(home, '.gemini', 'settings.json'), '~/.gemini/settings.json', enable, {
          command: bin,
          args: [mcpScript]
        })
        upsertRuleBlock(path.join(home, '.gemini', 'GEMINI.md'), enable)
      }
    },
    {
      id: 'qwen-code',
      present: (home) => existsAny(home, ['.qwen', '.qwen-code']),
      statuses: (home) => [
        hasMcpJsonProperty(path.join(home, '.qwen', 'settings.json'), 'mcpServers'),
        hasMcpJsonProperty(path.join(home, '.qwen-code', 'settings.json'), 'mcpServers'),
        hasRuleBlock(path.join(home, '.qwen', 'QWEN.md'))
      ],
      apply: (home, enable) => {
        const dir = fs.existsSync(path.join(home, '.qwen-code')) && !fs.existsSync(path.join(home, '.qwen')) ? '.qwen-code' : '.qwen'
        upsertJsonMcpServer(path.join(home, dir, 'settings.json'), `~/${dir}/settings.json`, enable, {
          command: bin,
          args: [mcpScript]
        })
        upsertRuleBlock(path.join(home, dir, 'QWEN.md'), enable)
      }
    },
    {
      id: 'codebuddy',
      present: (home) => existsAny(home, ['.codebuddy']),
      statuses: (home) => [hasMcpJsonProperty(path.join(home, '.codebuddy', 'settings.json'), 'mcpServers')],
      apply: (home, enable) => {
        upsertJsonMcpServer(path.join(home, '.codebuddy', 'settings.json'), '~/.codebuddy/settings.json', enable, {
          command: bin,
          args: [mcpScript]
        })
      }
    },
    {
      id: 'kiro',
      present: (home) => existsAny(home, ['.kiro']),
      statuses: (home) => [hasMcpJsonProperty(path.join(home, '.kiro', 'settings', 'mcp.json'), 'mcpServers')],
      apply: (home, enable) => {
        upsertJsonMcpServer(path.join(home, '.kiro', 'settings', 'mcp.json'), '~/.kiro/settings/mcp.json', enable, {
          command: bin,
          args: [mcpScript]
        })
      }
    },
    {
      id: 'cursor',
      present: (home) => existsAny(home, ['.cursor']),
      statuses: (home) => [
        hasMcpJsonProperty(path.join(home, '.cursor', 'mcp.json'), 'mcpServers'),
        hasRuleBlock(path.join(home, '.cursor', 'rules', 'deliverables-radar.mdc'))
      ],
      apply: (home, enable) => {
        upsertJsonMcpServer(path.join(home, '.cursor', 'mcp.json'), '~/.cursor/mcp.json', enable, {
          command: bin,
          args: [mcpScript]
        })
        upsertRuleBlock(
          path.join(home, '.cursor', 'rules', 'deliverables-radar.mdc'),
          enable,
          `---\ndescription: Deliverables Radar\nalwaysApply: true\n---\n${RULE_TEXT}`
        )
      }
    },
    {
      id: 'copilot',
      present: (home) => existsAny(home, ['.copilot']),
      statuses: (home) => [
        hasMcpJsonProperty(path.join(home, '.copilot', 'mcp-config.json'), 'mcpServers'),
        hasRuleBlock(path.join(home, '.copilot', 'AGENTS.md'))
      ],
      apply: (home, enable) => {
        upsertJsonMcpServer(path.join(home, '.copilot', 'mcp-config.json'), '~/.copilot/mcp-config.json', enable, {
          command: bin,
          args: [mcpScript]
        })
        upsertRuleBlock(path.join(home, '.copilot', 'AGENTS.md'), enable)
      }
    },
    {
      id: 'opencode',
      present: (home) => existsAny(home, ['.config/opencode', '.local/share/opencode', '.opencode.json']),
      statuses: (home) => [
        hasMcpJsonProperty(path.join(home, '.config', 'opencode', 'opencode.json'), 'mcp'),
        hasRuleBlock(path.join(home, '.config', 'opencode', 'AGENTS.md'))
      ],
      apply: (home, enable) => {
        const file = fs.existsSync(path.join(home, '.opencode.json'))
          ? path.join(home, '.opencode.json')
          : path.join(home, '.config', 'opencode', 'opencode.json')
        upsertOpenCodeMcp(file, 'opencode.json', enable, bin, mcpScript)
        upsertRuleBlock(path.join(home, '.config', 'opencode', 'AGENTS.md'), enable)
      }
    },
    {
      id: 'opencode2',
      present: (home) => existsAny(home, ['.config/opencode', '.local/share/opencode2', '.opencode.json']),
      statuses: (home) => [
        hasMcpJsonProperty(path.join(home, '.config', 'opencode', 'opencode.json'), 'mcp'),
        hasRuleBlock(path.join(home, '.config', 'opencode', 'AGENTS.md'))
      ],
      apply: (home, enable) => {
        const file = fs.existsSync(path.join(home, '.opencode.json'))
          ? path.join(home, '.opencode.json')
          : path.join(home, '.config', 'opencode', 'opencode.json')
        upsertOpenCodeMcp(file, 'opencode.json', enable, bin, mcpScript)
        upsertRuleBlock(path.join(home, '.config', 'opencode', 'AGENTS.md'), enable)
      }
    },
    {
      id: 'pi',
      present: (home) => existsAny(home, ['.pi/agent', '.pi']),
      statuses: (home) => [
        hasMcpJsonProperty(path.join(home, '.pi', 'agent', 'mcp.json'), 'mcpServers'),
        hasRuleBlock(path.join(home, '.pi', 'agent', 'AGENTS.md'))
      ],
      apply: (home, enable) => {
        upsertJsonMcpServer(path.join(home, '.pi', 'agent', 'mcp.json'), '~/.pi/agent/mcp.json', enable, {
          command: bin,
          args: [mcpScript]
        })
        upsertRuleBlock(path.join(home, '.pi', 'agent', 'AGENTS.md'), enable)
      }
    },
    {
      id: 'omp',
      present: (home) => existsAny(home, ['.omp/agent', '.omp']),
      statuses: (home) => [
        hasMcpJsonProperty(path.join(home, '.omp', 'agent', 'mcp.json'), 'mcpServers'),
        hasRuleBlock(path.join(home, '.omp', 'agent', 'AGENTS.md'))
      ],
      apply: (home, enable) => {
        upsertJsonMcpServer(path.join(home, '.omp', 'agent', 'mcp.json'), '~/.omp/agent/mcp.json', enable, {
          command: bin,
          args: [mcpScript]
        })
        upsertRuleBlock(path.join(home, '.omp', 'agent', 'AGENTS.md'), enable)
      }
    },
    {
      id: 'prime-agent',
      present: (home) => existsAny(home, ['.prime/agent', '.prime']),
      statuses: (home) => [
        hasMcpJsonProperty(path.join(home, '.prime', 'agent', 'mcp.json'), 'mcpServers'),
        hasRuleBlock(path.join(home, '.prime', 'agent', 'AGENTS.md'))
      ],
      apply: (home, enable) => {
        upsertJsonMcpServer(path.join(home, '.prime', 'agent', 'mcp.json'), '~/.prime/agent/mcp.json', enable, {
          command: bin,
          args: [mcpScript]
        })
        upsertRuleBlock(path.join(home, '.prime', 'agent', 'AGENTS.md'), enable)
      }
    },
    {
      id: 'zcode',
      present: (home) => existsAny(home, ['.zcode']),
      statuses: (home) => [hasZcodeMcp(path.join(home, '.zcode', 'cli', 'config.json'))],
      apply: (home, enable) => {
        upsertZcodeMcp(path.join(home, '.zcode', 'cli', 'config.json'), '~/.zcode/cli/config.json', enable, bin, mcpScript)
      }
    },
    {
      id: 'droid',
      present: (home) => existsAny(home, ['.factory']),
      statuses: (home) => [hasMcpJsonProperty(path.join(home, '.factory', 'mcp.json'), 'mcpServers')],
      apply: (home, enable) => {
        upsertJsonMcpServer(path.join(home, '.factory', 'mcp.json'), '~/.factory/mcp.json', enable, {
          command: bin,
          args: [mcpScript]
        })
      }
    },
    {
      id: 'grok',
      present: (home) => existsAny(home, ['.grok']),
      statuses: (home) => [hasCodexSection(path.join(home, '.grok', 'config.toml'))],
      apply: (home, enable) => {
        upsertCodexToml(path.join(home, '.grok', 'config.toml'), enable, bin, mcpScript)
      }
    },
    {
      id: 'amp',
      present: (home) => existsAny(home, ['.config/amp']),
      statuses: (home) => [hasAmpMcp(path.join(home, '.config', 'amp', 'settings.json'))],
      apply: (home, enable) => {
        upsertAmpMcp(path.join(home, '.config', 'amp', 'settings.json'), '~/.config/amp/settings.json', enable, {
          command: bin,
          args: [mcpScript]
        })
      }
    },
    {
      id: 'qoder-cn',
      present: (home) => isQoderCnCliPresent(home),      statuses: (home) => [
        hasOurStopHook(path.join(home, '.qoder-cn', 'settings.json')),
        hasMcpJsonProperty(path.join(home, '.qoder-cn', 'settings.json'), 'mcpServers'),
        hasMcpJsonProperty(path.join(home, '.qoder-cn', 'mcp.json'), 'mcpServers')
      ],
      apply: (home, enable) => {
        upsertStopHook(path.join(home, '.qoder-cn', 'settings.json'), '~/.qoder-cn/settings.json', enable, hookCommand())
        upsertJsonMcpServer(path.join(home, '.qoder-cn', 'settings.json'), '~/.qoder-cn/settings.json', enable, {
          command: bin,
          args: [mcpScript]
        })
        upsertJsonMcpServer(path.join(home, '.qoder-cn', 'mcp.json'), '~/.qoder-cn/mcp.json', enable, {
          command: bin,
          args: [mcpScript]
        })
      }
    }
  ]
}

export function applyAdditionalAgentIntegrations({ pluginRoot, enable, homeDir, agentIds }) {
  const home = homeDir || os.homedir()
  const filter = Array.isArray(agentIds) ? new Set(agentIds) : null
  const targets = additionalTargets(pluginRoot)
  for (const target of targets) {
    if (filter && !filter.has(target.id)) continue
    if (enable) {
      if (!target.present(home)) continue
    } else if (!target.present(home) && !target.statuses(home).some(Boolean)) {
      // Allow cleanup of this plugin's own stale keys even after the CLI was removed.
      continue
    }
    target.apply(home, Boolean(enable))
  }
}

export function getAdditionalAgentIntegrationStatus(pluginRoot, homeDir) {
  const home = homeDir || os.homedir()
  const targets = additionalTargets(pluginRoot)
  const installed = []
  const presentAgents = []
  const details = {}
  for (const target of targets) {
    if (!target.present(home)) continue
    presentAgents.push(target.id)
    const flags = target.statuses(home)
    const ok = flags.some(Boolean)
    details[target.id] = ok
    if (ok) installed.push(target.id)
  }
  return { installedAgents: installed, agentDetails: details, presentAgents }
}

