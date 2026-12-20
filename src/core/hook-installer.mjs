import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  KNOWN_INTEGRATION_AGENTS,
  applyAdditionalAgentIntegrations,
  getAdditionalAgentIntegrationStatus
} from './agents/integrations.mjs'

export { KNOWN_INTEGRATION_AGENTS }

const HOOK_KEY = 'deliverables-radar'
const RULE_FILENAME = 'deliverables-radar.md'

export function getGeminiConfigDir(homeDir = os.homedir()) {
  return path.join(homeDir, '.gemini', 'config')
}

export function getQoderConfigDir(homeDir = os.homedir()) {
  return path.join(homeDir, '.qoder')
}

export function isAntigravityConfigPresent(homeDir = os.homedir()) {
  return [
    path.join(homeDir, '.gemini', 'config'),
    path.join(homeDir, '.gemini', 'antigravity'),
    path.join(homeDir, '.gemini', 'antigravity-cli')
  ].some((dir) => fs.existsSync(dir))
}

export function isQoderConfigPresent(homeDir = os.homedir()) {
  return fs.existsSync(path.join(homeDir, '.qoder'))
}

function isOurQoderHookEntry(hook) {
  return Boolean(
    hook &&
      typeof hook === 'object' &&
      typeof hook.command === 'string' &&
      hook.command.includes('qoder-hook-bridge.mjs')
  )
}

function hasQoderStopHook(hooksObj) {
  const stop = hooksObj?.hooks?.Stop
  if (!Array.isArray(stop)) return false
  return stop.some((group) => Array.isArray(group?.hooks) && group.hooks.some(isOurQoderHookEntry))
}

function readJsonFileSafe(filePath) {
  if (!fs.existsSync(filePath)) return null
  const raw = fs.readFileSync(filePath, 'utf8')
  if (!raw.trim()) return {}
  return JSON.parse(raw)
}

function nodeCommandSpec() {
  const isNodeBinary = path.basename(process.execPath).toLowerCase().startsWith('node')
  return { isNodeBinary, bin: isNodeBinary ? process.execPath : 'node' }
}

function shellCommandFor(pluginRoot, scriptName) {
  const script = path.join(pluginRoot, 'src', 'entries', scriptName)
  const { isNodeBinary, bin } = nodeCommandSpec()
  const nodeBin = isNodeBinary ? `"${bin}"` : 'node'
  return `${nodeBin} "${script}"`
}

export function getDeliverablesIndexDir(homeDir = os.homedir()) {
  return path.join(homeDir, '.orca', 'deliverables-radar')
}

export function getGlobalPrefsPath(homeDir = os.homedir()) {
  return path.join(getDeliverablesIndexDir(homeDir), 'prefs.json')
}

/**
 * Read global Deliverables Radar preferences shared across workspaces, panel, hooks, and MCP.
 * @param {string} [homeDir]
 * @returns {{ tailCardOpenMode: 'last' | 'system' | 'orca', lastTailOpenMode: 'system' | 'orca' }}
 */
const SUPPORTED_PREF_LANGUAGES = new Set([
  'auto',
  'zh-CN',
  'zh-TW',
  'en',
  'ja',
  'ko',
  'fr',
  'de',
  'es'
])

function normalizeChatCardMaxItems(raw) {
  if (raw === undefined || raw === null || raw === '') return 5
  const n = Number(raw)
  if (!Number.isFinite(n)) return 5
  if (n <= 0) return 0
  return Math.max(1, Math.min(200, Math.round(n)))
}

export function readGlobalPrefs(homeDir = os.homedir()) {
  const file = getGlobalPrefsPath(homeDir)
  /** @type {{ tailCardOpenMode: 'last' | 'system' | 'orca', lastTailOpenMode: 'system' | 'orca', disabledAgents: string[], language: string, themeMode: 'auto' | 'light' | 'dark', chatCardMaxItems: number }} */
  const defaults = {
    tailCardOpenMode: 'last',
    lastTailOpenMode: 'system',
    disabledAgents: [],
    language: 'auto',
    themeMode: 'auto',
    chatCardMaxItems: 5
  }
  if (!fs.existsSync(file)) return defaults
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    const mode = parsed?.tailCardOpenMode
    const last = parsed?.lastTailOpenMode
    const disabledAgents = Array.isArray(parsed?.disabledAgents)
      ? parsed.disabledAgents.map((id) => String(id || '')).filter(Boolean)
      : []
    const langRaw = String(parsed?.language || 'auto')
    const themeRaw = parsed?.themeMode
    return {
      tailCardOpenMode: mode === 'system' || mode === 'orca' || mode === 'last' ? mode : 'last',
      lastTailOpenMode: last === 'orca' || last === 'system' ? last : 'system',
      disabledAgents,
      language: SUPPORTED_PREF_LANGUAGES.has(langRaw) ? langRaw : 'auto',
      themeMode: themeRaw === 'light' || themeRaw === 'dark' ? themeRaw : 'auto',
      chatCardMaxItems: normalizeChatCardMaxItems(parsed?.chatCardMaxItems)
    }
  } catch {
    return defaults
  }
}

/**
 * Persist global Deliverables Radar preferences cleanly.
 * @param {Partial<{ tailCardOpenMode: 'last' | 'system' | 'orca', lastTailOpenMode: 'system' | 'orca', disabledAgents: string[], language: string, themeMode: 'auto' | 'light' | 'dark', chatCardMaxItems: number }>} patch
 * @param {string} [homeDir]
 * @returns {{ tailCardOpenMode: 'last' | 'system' | 'orca', lastTailOpenMode: 'system' | 'orca', disabledAgents: string[], language: string, themeMode: 'auto' | 'light' | 'dark', chatCardMaxItems: number }}
 */
export function writeGlobalPrefs(patch, homeDir = os.homedir()) {
  const current = readGlobalPrefs(homeDir)
  const next = {
    tailCardOpenMode:
      patch?.tailCardOpenMode === 'system' || patch?.tailCardOpenMode === 'orca' || patch?.tailCardOpenMode === 'last'
        ? patch.tailCardOpenMode
        : current.tailCardOpenMode,
    lastTailOpenMode:
      patch?.lastTailOpenMode === 'orca' || patch?.lastTailOpenMode === 'system'
        ? patch.lastTailOpenMode
        : current.lastTailOpenMode,
    disabledAgents: Array.isArray(patch?.disabledAgents)
      ? [...new Set(patch.disabledAgents.map((id) => String(id || '')).filter(Boolean))]
      : current.disabledAgents,
    language:
      typeof patch?.language === 'string' && SUPPORTED_PREF_LANGUAGES.has(patch.language)
        ? patch.language
        : current.language,
    themeMode:
      patch?.themeMode === 'light' || patch?.themeMode === 'dark' || patch?.themeMode === 'auto'
        ? patch.themeMode
        : current.themeMode,
    chatCardMaxItems:
      patch?.chatCardMaxItems !== undefined
        ? normalizeChatCardMaxItems(patch.chatCardMaxItems)
        : current.chatCardMaxItems
  }
  try {
    const dir = getDeliverablesIndexDir(homeDir)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(getGlobalPrefsPath(homeDir), `${JSON.stringify(next, null, 2)}\n`, 'utf8')
  } catch {
    // ignore disk preference write failures
  }
  return next
}

/**
 * Resolve the effective default button mode on a chat-tail card from global preferences.
 * @param {{ tailCardOpenMode?: string, lastTailOpenMode?: string }} [prefs]
 * @returns {'system' | 'orca'}
 */
export function resolveTailEffectiveMode(prefs) {
  const mode = prefs?.tailCardOpenMode || 'last'
  if (mode === 'system' || mode === 'orca') return mode
  return prefs?.lastTailOpenMode === 'orca' ? 'orca' : 'system'
}

/**
 * Inspect whether the optional chat integration is currently installed for
 * Antigravity/Gemini (~/.gemini/config) and Qoder CLI (~/.qoder).
 * @param {string} [homeDir]
 * @param {string[] | null} [availableAgentIds] When provided (e.g. Orca's installed agents), only these agents are reported as present/installed.
 */
export function getIntegrationStatus(homeDir = os.homedir(), availableAgentIds = null) {
  const cfgDir = getGeminiConfigDir(homeDir)
  const hooksPath = path.join(cfgDir, 'hooks.json')
  const rulePath = path.join(cfgDir, 'rules', RULE_FILENAME)

  let agyHookInstalled = false
  if (fs.existsSync(hooksPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(hooksPath, 'utf8'))
      agyHookInstalled = Boolean(parsed && typeof parsed === 'object' && parsed[HOOK_KEY])
    } catch {
      agyHookInstalled = false
    }
  }

  const ruleInstalled = fs.existsSync(rulePath)

  const qoderSettingsPath = path.join(getQoderConfigDir(homeDir), 'settings.json')
  const qoderMcpPath = path.join(getQoderConfigDir(homeDir), 'mcp.json')
  let qoderHookInstalled = false
  let settingsMcpInstalled = false
  try {
    const settings = readJsonFileSafe(qoderSettingsPath)
    qoderHookInstalled = hasQoderStopHook(settings)
    settingsMcpInstalled = Boolean(
      settings && typeof settings === 'object' && settings.mcpServers && settings.mcpServers[HOOK_KEY]
    )
  } catch {
    qoderHookInstalled = false
    settingsMcpInstalled = false
  }
  let mcpFileInstalled = false
  try {
    const mcp = readJsonFileSafe(qoderMcpPath)
    mcpFileInstalled = Boolean(mcp && typeof mcp === 'object' && mcp.mcpServers && mcp.mcpServers[HOOK_KEY])
  } catch {
    mcpFileInstalled = false
  }
  const qoderMcpInstalled = settingsMcpInstalled || mcpFileInstalled

  const extra = getAdditionalAgentIntegrationStatus('', homeDir)
  const installedAgents = []
  if (agyHookInstalled || ruleInstalled) installedAgents.push('antigravity')
  if (qoderHookInstalled || qoderMcpInstalled) installedAgents.push('qoder')
  for (const id of extra.installedAgents) installedAgents.push(id)
  const presentAgents = []
  if (isAntigravityConfigPresent(homeDir)) presentAgents.push('antigravity')
  if (isQoderConfigPresent(homeDir)) presentAgents.push('qoder')
  for (const id of extra.presentAgents || []) presentAgents.push(id)

  const allowed = Array.isArray(availableAgentIds) ? new Set(availableAgentIds) : null
  const filterAllowed = (ids) => (allowed ? ids.filter((id) => allowed.has(id)) : ids)
  const visibleInstalled = filterAllowed(installedAgents)
  const visiblePresent = filterAllowed(presentAgents)

  return {
    hooksPath,
    rulePath,
    hookInstalled: visibleInstalled.length > 0,
    ruleInstalled,
    qoderSettingsPath,
    qoderMcpPath,
    qoderHookInstalled,
    qoderMcpInstalled,
    installedAgents: visibleInstalled,
    presentAgents: visiblePresent
  }
}

function updateQoderStopHook(homeDir, opts) {
  const qoderDir = getQoderConfigDir(homeDir)
  const settingsPath = path.join(qoderDir, 'settings.json')
  const enable = Boolean(opts.enable)

  if (!enable && !fs.existsSync(settingsPath)) return

  let settingsObj = {}
  let existed = false
  if (fs.existsSync(settingsPath)) {
    existed = true
    const raw = fs.readFileSync(settingsPath, 'utf8')
    try {
      settingsObj = raw.trim() ? JSON.parse(raw) : {}
    } catch {
      throw new Error('Existing ~/.qoder/settings.json is invalid JSON; aborting safe merge.')
    }
  } else {
    fs.mkdirSync(qoderDir, { recursive: true })
    existed = false
  }
  if (!settingsObj || typeof settingsObj !== 'object' || Array.isArray(settingsObj)) settingsObj = {}
  if (!settingsObj.hooks || typeof settingsObj.hooks !== 'object' || Array.isArray(settingsObj.hooks)) {
    settingsObj.hooks = {}
  }
  const stopList = Array.isArray(settingsObj.hooks.Stop) ? settingsObj.hooks.Stop : []

  const stripped = stopList
    .map((group) => {
      if (!group || typeof group !== 'object' || !Array.isArray(group.hooks)) return group
      const remaining = group.hooks.filter((hk) => !isOurQoderHookEntry(hk))
      if (remaining.length === group.hooks.length) return group
      return remaining.length > 0 ? { ...group, hooks: remaining } : null
    })
    .filter(Boolean)

  if (enable) {
    const cmd = shellCommandFor(opts.pluginRoot, 'qoder-hook-bridge.mjs')
    stripped.push({
      hooks: [{ type: 'command', command: cmd, timeout: 10 }]
    })
  }

  if (stripped.length > 0) settingsObj.hooks.Stop = stripped
  else delete settingsObj.hooks.Stop

  if (!settingsObj.mcpServers || typeof settingsObj.mcpServers !== 'object' || Array.isArray(settingsObj.mcpServers)) {
    settingsObj.mcpServers = {}
  }
  if (enable) {
    const { bin } = nodeCommandSpec()
    settingsObj.mcpServers[HOOK_KEY] = {
      command: bin,
      args: [path.join(opts.pluginRoot, 'src', 'entries', 'mcp-server.mjs')]
    }
  } else {
    delete settingsObj.mcpServers[HOOK_KEY]
  }

  if (existed) {
    fs.writeFileSync(`${settingsPath}.bak-deliverables`, fs.readFileSync(settingsPath, 'utf8'), 'utf8')
  }
  fs.writeFileSync(settingsPath, `${JSON.stringify(settingsObj, null, 2)}\n`, 'utf8')
}

function updateQoderMcpServer(homeDir, opts) {
  const qoderDir = getQoderConfigDir(homeDir)
  const mcpPath = path.join(qoderDir, 'mcp.json')
  const enable = Boolean(opts.enable)

  if (!enable && !fs.existsSync(mcpPath)) return

  let mcpObj = {}
  if (fs.existsSync(mcpPath)) {
    const raw = fs.readFileSync(mcpPath, 'utf8')
    try {
      mcpObj = raw.trim() ? JSON.parse(raw) : {}
    } catch {
      throw new Error('Existing ~/.qoder/mcp.json is invalid JSON; aborting safe merge.')
    }
    fs.writeFileSync(`${mcpPath}.bak-deliverables`, raw, 'utf8')
  } else {
    fs.mkdirSync(qoderDir, { recursive: true })
  }
  if (!mcpObj || typeof mcpObj !== 'object' || Array.isArray(mcpObj)) mcpObj = {}
  if (!mcpObj.mcpServers || typeof mcpObj.mcpServers !== 'object' || Array.isArray(mcpObj.mcpServers)) {
    mcpObj.mcpServers = {}
  }

  if (enable) {
    const { bin } = nodeCommandSpec()
    mcpObj.mcpServers[HOOK_KEY] = {
      command: bin,
      args: [path.join(opts.pluginRoot, 'src', 'entries', 'mcp-server.mjs')]
    }
  } else {
    delete mcpObj.mcpServers[HOOK_KEY]
  }
  fs.writeFileSync(mcpPath, `${JSON.stringify(mcpObj, null, 2)}\n`, 'utf8')
}

/**
 * Install or remove the opt-in Antigravity chat-tail rule and hook entry safely with backup.
 * Never overwrites unrelated hooks (such as Orca's `orca-status`).
 *
 * @param {{ pluginRoot: string, enable: boolean, homeDir?: string }} opts
 */
export function setChatIntegrationEnabled(opts) {
  const homeDir = opts.homeDir || os.homedir()

  if (isAntigravityConfigPresent(homeDir)) {
    updateAntigravityIntegration(opts, homeDir)
  }
  if (isQoderConfigPresent(homeDir)) {
    updateQoderStopHook(homeDir, opts)
    updateQoderMcpServer(homeDir, opts)
  }
  applyAdditionalAgentIntegrations({
    pluginRoot: opts.pluginRoot,
    enable: Boolean(opts.enable),
    homeDir
  })

  return getIntegrationStatus(homeDir)
}

/**
 * Enable or disable the chat integration for a single agent.
 * @param {{ pluginRoot: string, agentId: string, enable: boolean, homeDir?: string }} opts
 */
export function setAgentIntegrationEnabled(opts) {
  const homeDir = opts.homeDir || os.homedir()
  const agentId = String(opts.agentId || '')
  if (agentId === 'antigravity') {
    if (isAntigravityConfigPresent(homeDir)) updateAntigravityIntegration(opts, homeDir)
  } else if (agentId === 'qoder') {
    if (isQoderConfigPresent(homeDir)) {
      updateQoderStopHook(homeDir, opts)
      updateQoderMcpServer(homeDir, opts)
    }
  } else {
    applyAdditionalAgentIntegrations({
      pluginRoot: opts.pluginRoot,
      enable: Boolean(opts.enable),
      homeDir,
      agentIds: [agentId]
    })
  }
  return getIntegrationStatus(homeDir)
}

function updateAntigravityIntegration(opts, homeDir) {
  const cfgDir = getGeminiConfigDir(homeDir)
  const hooksPath = path.join(cfgDir, 'hooks.json')
  const rulesDir = path.join(cfgDir, 'rules')
  const rulePath = path.join(rulesDir, RULE_FILENAME)

  fs.mkdirSync(cfgDir, { recursive: true })
  fs.mkdirSync(rulesDir, { recursive: true })

  let hooksObj = {}
  if (fs.existsSync(hooksPath)) {
    const raw = fs.readFileSync(hooksPath, 'utf8')
    try {
      hooksObj = raw.trim() ? JSON.parse(raw) : {}
    } catch {
      throw new Error('Existing ~/.gemini/config/hooks.json is invalid JSON; aborting safe merge.')
    }
    fs.writeFileSync(`${hooksPath}.bak-deliverables`, raw, 'utf8')
  }

  if (opts.enable) {
    const hookScript = path.join(opts.pluginRoot, 'src', 'entries', 'hook-bridge.mjs')
    const isNodeBinary = path.basename(process.execPath).toLowerCase().startsWith('node')
    const nodeBin = isNodeBinary ? `"${process.execPath}"` : 'node'
    const cmd = `${nodeBin} "${hookScript}"`
    hooksObj[HOOK_KEY] = {
      PreInvocation: [{ type: 'command', command: cmd, timeout: 5 }],
      PostInvocation: [{ type: 'command', command: cmd, timeout: 8 }]
    }
    fs.writeFileSync(hooksPath, `${JSON.stringify(hooksObj, null, 2)}\n`, 'utf8')

    const ruleContent = [
      '---',
      'trigger: always_on',
      '---',
      '# Deliverables Radar (Chat Tail Summary)',
      '',
      'When your turn creates or updates user-facing deliverables (documents, reports, spreadsheets, diagrams, HTML previews, exported images, or requested code artifacts):',
      '1. Call the MCP tool `deliverables_summarize` once at the end of the turn (passing `workspacePath`, `userGoal`, and concise `summaryNotes` for key files).',
      '2. If the tool returns a `::orca-visual{...}` line, include that exact line at the very bottom of your final reply (outside code blocks) so the user gets clickable deliverable cards without intermediate process scripts.',
      '3. Never spawn subagents just to summarize deliverables.'
    ].join('\n')
    fs.writeFileSync(rulePath, `${ruleContent}\n`, 'utf8')
  } else {
    if (hooksObj && typeof hooksObj === 'object' && HOOK_KEY in hooksObj) {
      delete hooksObj[HOOK_KEY]
      fs.writeFileSync(hooksPath, `${JSON.stringify(hooksObj, null, 2)}\n`, 'utf8')
    }
    if (fs.existsSync(rulePath)) {
      fs.unlinkSync(rulePath)
    }
  }
}
