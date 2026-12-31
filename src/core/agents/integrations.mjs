import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { FileTransaction, requireObject } from '../file-transaction.mjs'

export const MCP_SERVER_KEY = 'deliverables-radar'
export const CORE_INTEGRATION_IDS = ['antigravity', 'qoder']
export const ADDITIONAL_AGENT_IDS = [
  'claude',
  'codex',
  'codebuddy',
  'copilot',
  'opencode',
  'opencode2',
  'pi',
  'omp',
  'grok',
  'qoder-cn'
]
export const KNOWN_INTEGRATION_AGENTS = [...CORE_INTEGRATION_IDS, ...ADDITIONAL_AGENT_IDS]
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

function configWriters(tx) {
  function readJsonFile(file, label) {
    if (!tx.exists(file)) return { exists: false, obj: {} }
    const raw = tx.read(file)
    if (!raw.trim()) return { exists: true, raw, obj: {} }
    let obj
    try { obj = JSON.parse(raw) }
    catch { throw new Error(`Existing ${label} is invalid JSON; aborting safe merge.`) }
    return { exists: true, raw, obj: requireObject(obj, label) }
  }

  function upsertJsonMcpServer(file, label, enable, entry) {
    if (!enable && !tx.exists(file)) return
    const { obj } = readJsonFile(file, label)
    requireObject(obj, label)
    if (obj.mcpServers === undefined) obj.mcpServers = {}
    else requireObject(obj.mcpServers, `${label}.mcpServers`)
    if (enable) {
      obj.mcpServers[MCP_SERVER_KEY] = entry
    } else {
      if (!(MCP_SERVER_KEY in obj.mcpServers)) return
      delete obj.mcpServers[MCP_SERVER_KEY]
    }
    tx.write(file, `${JSON.stringify(obj, null, 2)}\n`)
  }

  function upsertOpenCodeMcp(file, label, enable, bin, script) {
    if (!enable && !tx.exists(file)) return
    const { obj } = readJsonFile(file, label)
    requireObject(obj, label)
    if (obj.mcp === undefined) obj.mcp = {}
    else requireObject(obj.mcp, `${label}.mcp`)
    if (enable) {
      obj.mcp[MCP_SERVER_KEY] = { type: 'local', command: [bin, script], enabled: true }
    } else {
      if (!(MCP_SERVER_KEY in obj.mcp)) return
      delete obj.mcp[MCP_SERVER_KEY]
    }
    tx.write(file, `${JSON.stringify(obj, null, 2)}\n`)
  }

  function upsertCodexToml(file, enable, bin, script) {
    if (!enable && !tx.exists(file)) return
    const existed = tx.exists(file)
    const originalText = existed ? tx.read(file) : ''
    const header = `[mcp_servers.${MCP_SERVER_KEY}]`
    const sectionRe = /(?:^|\r?\n)\[mcp_servers\.deliverables-radar\]\r?\n[\s\S]*?(?=\r?\n\[[^\]\r\n]+\]|$)/
    const hadSection = sectionRe.test(originalText)
    if (!enable && !hadSection) return
    let text = originalText.replace(sectionRe, '').replace(/\s+$/, '')
    if (enable) {
      const section = [
        header,
        `command = ${JSON.stringify(bin)}`,
        `args = [${JSON.stringify(script)}]`,
        'startup_timeout_sec = 20'
      ].join('\n')
      text = `${text ? `${text}\n\n` : ''}${section}\n`
      tx.write(file, text)
      return
    }
    if (!text) {
      tx.remove(file, false)
      return
    }
    tx.write(file, `${text}\n`)
  }

  function isOurHook(hook) {
    return Boolean(
      hook && typeof hook === 'object' && typeof hook.command === 'string' && hook.command.includes('qoder-hook-bridge.mjs')
    )
  }

  function hasOurStopHook(settingsPath) {
    try {
      if (!tx.exists(settingsPath)) return false
      const obj = JSON.parse(tx.read(settingsPath))
      const stop = obj?.hooks?.Stop
      return Array.isArray(stop) && stop.some((g) => Array.isArray(g?.hooks) && g.hooks.some(isOurHook))
    } catch {
      return false
    }
  }

  function upsertStopHook(file, label, enable, command) {
    if (!enable && !tx.exists(file)) return
    const { obj } = readJsonFile(file, label)
    requireObject(obj, label)
    if (obj.hooks === undefined) obj.hooks = {}
    else requireObject(obj.hooks, `${label}.hooks`)
    if (obj.hooks.Stop !== undefined && !Array.isArray(obj.hooks.Stop)) throw new Error(`${label}.hooks.Stop must be an array`)
    const stopList = obj.hooks.Stop || []
    let hadHook = false
    const stripped = stopList
      .map((group) => {
        if (!group || typeof group !== 'object' || !Array.isArray(group.hooks)) return group
        const remaining = group.hooks.filter((hk) => !isOurHook(hk))
        if (remaining.length === group.hooks.length) return group
        hadHook = true
        return remaining.length > 0 ? { ...group, hooks: remaining } : null
      })
      .filter(Boolean)
    if (!enable && !hadHook) return
    if (enable) stripped.push({ hooks: [{ type: 'command', command, timeout: 10 }] })
    if (stripped.length > 0) obj.hooks.Stop = stripped
    else delete obj.hooks.Stop
    tx.write(file, `${JSON.stringify(obj, null, 2)}\n`)
  }

  function hasRuleBlock(file) {
    try {
      return tx.exists(file) && tx.read(file).includes(RULE_START)
    } catch {
      return false
    }
  }

  function upsertRuleBlock(file, enable, content = RULE_TEXT) {
    if (!enable && !tx.exists(file)) return
    const existed = tx.exists(file)
    const originalText = existed ? tx.read(file) : ''
    const blockRe = /\r?\n?<!-- deliverables-radar:start -->[\s\S]*?<!-- deliverables-radar:end -->\r?\n?/g
    if (!enable && !originalText.includes(RULE_START)) return
    let text = originalText.replace(blockRe, '').replace(/\s+$/, '')
    if (enable) {
      text = `${text ? `${text}\n\n` : ''}${RULE_START}\n${content}\n${RULE_END}\n`
      tx.write(file, text)
      return
    }
    if (!text) {
      tx.remove(file, false)
      return
    }
    tx.write(file, `${text}\n`)
  }

  function hasMcpJsonProperty(file, serversKey) {
    try {
      if (!tx.exists(file)) return false
      const obj = JSON.parse(tx.read(file))
      return Boolean(obj?.[serversKey]?.[MCP_SERVER_KEY] || obj?.mcpServers?.[MCP_SERVER_KEY] || obj?.mcp?.[MCP_SERVER_KEY])
    } catch {
      return false
    }
  }

  function hasCodexSection(file) {
    try {
      if (!tx.exists(file)) return false
      return /^\[mcp_servers\.deliverables-radar\]/m.test(tx.read(file))
    } catch {
      return false
    }
  }

  return { upsertJsonMcpServer, upsertOpenCodeMcp, upsertCodexToml, upsertStopHook, upsertRuleBlock, hasOurStopHook, hasRuleBlock, hasMcpJsonProperty, hasCodexSection }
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

export function getQoderCnConfigDir(home = os.homedir()) {
  return process.env.QODERCN_CONFIG_DIR?.trim() || path.join(home, '.qoder-cn')
}

export function isQoderCnCliPresent(home = os.homedir()) {
  const configDir = getQoderCnConfigDir(home)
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
function additionalTargets(pluginRoot, tx = new FileTransaction()) {
  const { upsertJsonMcpServer, upsertOpenCodeMcp, upsertCodexToml, upsertStopHook, upsertRuleBlock, hasOurStopHook, hasRuleBlock, hasMcpJsonProperty, hasCodexSection } = configWriters(tx)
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
        hasMcpJsonProperty(openCodeConfigPath(home), 'mcp'),
        hasRuleBlock(path.join(home, '.config', 'opencode', 'AGENTS.md'))
      ],
      apply: (home, enable) => {
        const file = openCodeConfigPath(home)
        upsertOpenCodeMcp(file, 'opencode.json', enable, bin, mcpScript)
        upsertRuleBlock(path.join(home, '.config', 'opencode', 'AGENTS.md'), enable)
      }
    },
    {
      id: 'opencode2',
      present: (home) => existsAny(home, ['.config/opencode', '.local/share/opencode2', '.opencode.json']),
      statuses: (home) => [
        hasMcpJsonProperty(openCodeConfigPath(home), 'mcp'),
        hasRuleBlock(path.join(home, '.config', 'opencode', 'AGENTS.md'))
      ],
      apply: (home, enable) => {
        const file = openCodeConfigPath(home)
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
      id: 'grok',
      present: (home) => existsAny(home, ['.grok']),
      statuses: (home) => [hasCodexSection(path.join(home, '.grok', 'config.toml'))],
      apply: (home, enable) => {
        upsertCodexToml(path.join(home, '.grok', 'config.toml'), enable, bin, mcpScript)
      }
    },
    {
      id: 'qoder-cn',
      present: (home) => isQoderCnCliPresent(home),
      statuses: (home) => {
        const configDir = getQoderCnConfigDir(home)
        return [
          hasOurStopHook(path.join(configDir, 'settings.json')),
          hasMcpJsonProperty(path.join(configDir, 'settings.json'), 'mcpServers'),
          hasMcpJsonProperty(path.join(configDir, 'mcp.json'), 'mcpServers')
        ]
      },
      apply: (home, enable) => {
        const configDir = getQoderCnConfigDir(home)
        if (enable && !fs.existsSync(configDir)) return
        upsertStopHook(path.join(configDir, 'settings.json'), 'qoder-cn/settings.json', enable, hookCommand())
        upsertJsonMcpServer(path.join(configDir, 'settings.json'), 'qoder-cn/settings.json', enable, {
          command: bin,
          args: [mcpScript]
        })
        upsertJsonMcpServer(path.join(configDir, 'mcp.json'), 'qoder-cn/mcp.json', enable, {
          command: bin,
          args: [mcpScript]
        })
      }
    }
  ]
}

function isOpenCode(id) { return id === 'opencode' || id === 'opencode2' }
function openCodeConfigPath(home) {
  return fs.existsSync(path.join(home, '.opencode.json')) ? path.join(home, '.opencode.json') : path.join(home, '.config', 'opencode', 'opencode.json')
}
function readOpenCodeOwners(home) {
  try {
    const prefs = JSON.parse(fs.readFileSync(path.join(home, '.orca', 'deliverables-radar', 'prefs.json'), 'utf8'))
    return Array.isArray(prefs.openCodeAgents) ? prefs.openCodeAgents.filter(isOpenCode) : null
  } catch { return null }
}

export function applyAdditionalAgentIntegrations({ pluginRoot, enable, homeDir, agentIds, transaction }) {
  const home = homeDir || os.homedir()
  const tx = transaction || new FileTransaction()
  const filter = Array.isArray(agentIds) ? new Set(agentIds) : null
  const targets = additionalTargets(pluginRoot, tx)
  const shared = targets.filter((target) => isOpenCode(target.id))
  let owners = readOpenCodeOwners(home)
  if (owners === null) owners = shared.filter((target) => target.present(home) && target.statuses(home).every(Boolean)).map((target) => target.id)
  let sharedChanged = false
  for (const target of targets) {
    if (filter && !filter.has(target.id)) continue
    if (enable) {
      if (!target.present(home)) continue
    } else if (!target.present(home) && !target.statuses(home).some(Boolean)) continue
    if (isOpenCode(target.id)) {
      owners = enable ? [...new Set([...owners, target.id])] : owners.filter((id) => id !== target.id)
      sharedChanged = true
    } else target.apply(home, Boolean(enable))
  }
  if (sharedChanged) {
    shared[0].apply(home, owners.length > 0)
    const file = path.join(home, '.orca', 'deliverables-radar', 'prefs.json')
    const prefs = tx.exists(file) ? requireObject(JSON.parse(tx.read(file)), file) : {}
    tx.write(file, `${JSON.stringify({ ...prefs, openCodeAgents: owners }, null, 2)}\n`)
  }
  if (!transaction) tx.commit()
}

export function getAdditionalAgentIntegrationStatus(pluginRoot, homeDir) {
  const home = homeDir || os.homedir()
  const targets = additionalTargets(pluginRoot)
  const installed = []
  const presentAgents = []
  const details = {}
  const owners = readOpenCodeOwners(home)
  for (const target of targets) {
    if (!target.present(home)) continue
    presentAgents.push(target.id)
    const flags = target.statuses(home)
    const ok = flags.every(Boolean) && (!isOpenCode(target.id) || owners === null || owners.includes(target.id))
    details[target.id] = ok
    if (ok) installed.push(target.id)
  }
  return { installedAgents: installed, agentDetails: details, presentAgents }
}

