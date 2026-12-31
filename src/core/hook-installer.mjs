import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { FileTransaction, requireObject } from './file-transaction.mjs'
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
  /** @type {{ tailCardOpenMode: 'last' | 'system' | 'orca', lastTailOpenMode: 'system' | 'orca', disabledAgents: string[], language: string, themeMode: 'auto' | 'light' | 'dark', chatCardMaxItems: number, extraExcludedGlobs: string[], filterProcessDeliverables: boolean, includeArchivedVersions: boolean }} */
  const defaults = {
    tailCardOpenMode: 'last',
    lastTailOpenMode: 'system',
    disabledAgents: [],
    language: 'auto',
    themeMode: 'auto',
    chatCardMaxItems: 5,
    extraExcludedGlobs: [],
    filterProcessDeliverables: true,
    includeArchivedVersions: false
  }
  if (!fs.existsSync(file)) return defaults
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    const mode = parsed?.tailCardOpenMode
    const last = parsed?.lastTailOpenMode
    const disabledAgents = Array.isArray(parsed?.disabledAgents)
      ? parsed.disabledAgents.map((id) => String(id || '')).filter(Boolean)
      : []
    const extraExcludedGlobs = Array.isArray(parsed?.extraExcludedGlobs)
      ? parsed.extraExcludedGlobs.map((p) => String(p || '').trim()).filter(Boolean)
      : []
    const langRaw = String(parsed?.language || 'auto')
    const themeRaw = parsed?.themeMode
    return {
      tailCardOpenMode: mode === 'system' || mode === 'orca' || mode === 'last' ? mode : 'last',
      lastTailOpenMode: last === 'orca' || last === 'system' ? last : 'system',
      disabledAgents,
      language: SUPPORTED_PREF_LANGUAGES.has(langRaw) ? langRaw : 'auto',
      themeMode: themeRaw === 'light' || themeRaw === 'dark' ? themeRaw : 'auto',
      chatCardMaxItems: normalizeChatCardMaxItems(parsed?.chatCardMaxItems),
      extraExcludedGlobs,
      filterProcessDeliverables: parsed?.filterProcessDeliverables !== false,
      includeArchivedVersions: parsed?.includeArchivedVersions === true
    }
  } catch {
    return defaults
  }
}

/**
 * Persist global Deliverables Radar preferences cleanly.
 * @param {Partial<{ tailCardOpenMode: 'last' | 'system' | 'orca', lastTailOpenMode: 'system' | 'orca', disabledAgents: string[], language: string, themeMode: 'auto' | 'light' | 'dark', chatCardMaxItems: number, extraExcludedGlobs: string[], filterProcessDeliverables: boolean, includeArchivedVersions: boolean }>} patch
 * @param {string} [homeDir]
 * @returns {{ tailCardOpenMode: 'last' | 'system' | 'orca', lastTailOpenMode: 'system' | 'orca', disabledAgents: string[], language: string, themeMode: 'auto' | 'light' | 'dark', chatCardMaxItems: number, extraExcludedGlobs: string[], filterProcessDeliverables: boolean, includeArchivedVersions: boolean }}
 */
export function writeGlobalPrefs(patch, homeDir = os.homedir(), transaction) {
  const tx = transaction || new FileTransaction()
  const file = getGlobalPrefsPath(homeDir)
  let raw = {}
  if (tx.exists(file)) {
    try {
      const parsed = JSON.parse(tx.read(file))
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) raw = parsed
    } catch {
      raw = {}
    }
  }
  const current = { ...readGlobalPrefs(homeDir), ...raw }
  const next = {
    ...raw,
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
        : current.chatCardMaxItems,
    extraExcludedGlobs: Array.isArray(patch?.extraExcludedGlobs)
      ? [...new Set(patch.extraExcludedGlobs.map((p) => String(p || '').trim()).filter(Boolean))]
      : current.extraExcludedGlobs,
    filterProcessDeliverables:
      typeof patch?.filterProcessDeliverables === 'boolean'
        ? patch.filterProcessDeliverables
        : current.filterProcessDeliverables,
    includeArchivedVersions:
      typeof patch?.includeArchivedVersions === 'boolean'
        ? patch.includeArchivedVersions
        : current.includeArchivedVersions
  }
  tx.write(file, `${JSON.stringify(next, null, 2)}\n`)
  if (!transaction) tx.commit()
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
  const agyMcpPath = path.join(cfgDir, 'mcp_config.json')
  let agyMcpInstalled = false
  if (fs.existsSync(agyMcpPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(agyMcpPath, 'utf8'))
      agyMcpInstalled = Boolean(parsed && typeof parsed === 'object' && parsed.mcpServers && parsed.mcpServers[HOOK_KEY])
    } catch {
      agyMcpInstalled = false
    }
  }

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
  if (agyHookInstalled && ruleInstalled && agyMcpInstalled) installedAgents.push('antigravity')
  if (qoderHookInstalled && settingsMcpInstalled && mcpFileInstalled) installedAgents.push('qoder')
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
    agyHookInstalled,
    agyMcpInstalled,
    qoderSettingsPath,
    qoderMcpPath,
    qoderHookInstalled,
    qoderMcpInstalled,
    installedAgents: visibleInstalled,
    presentAgents: visiblePresent
  }
}

function updateQoderStopHook(homeDir, opts) {
  const tx = opts.transaction
  const qoderDir = getQoderConfigDir(homeDir)
  const settingsPath = path.join(qoderDir, 'settings.json')
  const enable = Boolean(opts.enable)

  if (!enable && !tx.exists(settingsPath)) return

  let settingsObj = {}
  if (tx.exists(settingsPath)) {
    const raw = tx.read(settingsPath)
    try {
      settingsObj = raw.trim() ? JSON.parse(raw) : {}
    } catch {
      throw new Error('Existing ~/.qoder/settings.json is invalid JSON; aborting safe merge.')
    }
  }
  requireObject(settingsObj, settingsPath)
  if (settingsObj.hooks === undefined) settingsObj.hooks = {}
  else requireObject(settingsObj.hooks, 'hooks')
  if (settingsObj.hooks.Stop !== undefined && !Array.isArray(settingsObj.hooks.Stop)) throw new Error('hooks.Stop must be an array')
  const stopList = settingsObj.hooks.Stop || []
  let hadHook = false

  const stripped = stopList
    .map((group) => {
      if (!group || typeof group !== 'object' || !Array.isArray(group.hooks)) return group
      const remaining = group.hooks.filter((hk) => !isOurQoderHookEntry(hk))
      if (remaining.length === group.hooks.length) return group
      hadHook = true
      return remaining.length > 0 ? { ...group, hooks: remaining } : null
    })
    .filter(Boolean)

  if (settingsObj.mcpServers === undefined) settingsObj.mcpServers = {}
  else requireObject(settingsObj.mcpServers, 'mcpServers')
  const hadMcp = HOOK_KEY in settingsObj.mcpServers

  if (!enable && !hadHook && !hadMcp) return

  if (enable) {
    const cmd = shellCommandFor(opts.pluginRoot, 'qoder-hook-bridge.mjs')
    stripped.push({
      hooks: [{ type: 'command', command: cmd, timeout: 10 }]
    })
  }

  if (stripped.length > 0) settingsObj.hooks.Stop = stripped
  else delete settingsObj.hooks.Stop

  if (enable) {
    const { bin } = nodeCommandSpec()
    settingsObj.mcpServers[HOOK_KEY] = {
      command: bin,
      args: [path.join(opts.pluginRoot, 'src', 'entries', 'mcp-server.mjs')]
    }
  } else {
    delete settingsObj.mcpServers[HOOK_KEY]
  }

  tx.write(settingsPath, `${JSON.stringify(settingsObj, null, 2)}\n`)
}

function updateQoderMcpServer(homeDir, opts) {
  const tx = opts.transaction
  const qoderDir = getQoderConfigDir(homeDir)
  const mcpPath = path.join(qoderDir, 'mcp.json')
  const enable = Boolean(opts.enable)

  if (!enable && !tx.exists(mcpPath)) return

  let mcpObj = {}
  if (tx.exists(mcpPath)) {
    const raw = tx.read(mcpPath)
    try {
      mcpObj = raw.trim() ? JSON.parse(raw) : {}
    } catch {
      throw new Error('Existing ~/.qoder/mcp.json is invalid JSON; aborting safe merge.')
    }
  }
  requireObject(mcpObj, mcpPath)
  if (mcpObj.mcpServers === undefined) mcpObj.mcpServers = {}
  else requireObject(mcpObj.mcpServers, 'mcpServers')

  if (enable) {
    const { bin } = nodeCommandSpec()
    mcpObj.mcpServers[HOOK_KEY] = {
      command: bin,
      args: [path.join(opts.pluginRoot, 'src', 'entries', 'mcp-server.mjs')]
    }
  } else {
    if (!(HOOK_KEY in mcpObj.mcpServers)) return
    delete mcpObj.mcpServers[HOOK_KEY]
  }
  tx.write(mcpPath, `${JSON.stringify(mcpObj, null, 2)}\n`)
}

/**
 * Install or remove the opt-in Antigravity chat-tail rule and hook entry safely with backup.
 * Never overwrites unrelated hooks (such as Orca's `orca-status`).
 *
 * @param {{ pluginRoot: string, enable: boolean, homeDir?: string }} opts
 */
export function setChatIntegrationEnabled(opts) {
  const transaction = opts.transaction || new FileTransaction()
  const ownTransaction = !opts.transaction
  opts = { ...opts, transaction }
  const homeDir = opts.homeDir || os.homedir()

  const selected = opts.agentIds || KNOWN_INTEGRATION_AGENTS
  if (selected.includes('antigravity') && isAntigravityConfigPresent(homeDir)) {
    updateAntigravityIntegration(opts, homeDir)
  }
  if (selected.includes('qoder') && isQoderConfigPresent(homeDir)) {
    updateQoderStopHook(homeDir, opts)
    updateQoderMcpServer(homeDir, opts)
  }
  applyAdditionalAgentIntegrations({
    pluginRoot: opts.pluginRoot,
    enable: Boolean(opts.enable),
    homeDir,
    transaction,
    agentIds: opts.agentIds
  })

  if (ownTransaction) transaction.commit()
  return getIntegrationStatus(homeDir)
}

/**
 * Enable or disable the chat integration for a single agent.
 * @param {{ pluginRoot: string, agentId: string, enable: boolean, homeDir?: string }} opts
 */
export function setAgentIntegrationEnabled(opts) {
  const transaction = opts.transaction || new FileTransaction()
  const ownTransaction = !opts.transaction
  opts = { ...opts, transaction }
  const homeDir = opts.homeDir || os.homedir()
  const agentId = String(opts.agentId || '')
  if (opts.enable && Array.isArray(opts.availableAgentIds) && !opts.availableAgentIds.includes(agentId)) {
    throw new Error(`Agent unavailable in Orca: ${agentId}`)
  }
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
      transaction,
      agentIds: [agentId]
    })
  }
  if (ownTransaction) transaction.commit()
  return getIntegrationStatus(homeDir)
}

function buildAntigravityMcpSpec(pluginRoot) {
  const isNodeBinary = path.basename(process.execPath).toLowerCase().startsWith('node')
  const mcpBin = isNodeBinary ? process.execPath : 'node'
  const mcpScript = path.join(pluginRoot, 'src', 'entries', 'mcp-server.mjs')
  return { command: mcpBin, args: [mcpScript], disabled: false }
}

/**
 * Ensure Antigravity ~/.gemini/config/mcp_config.json includes deliverables-radar when hooks & rules are already installed.
 * @param {string} pluginRoot
 * @param {string} [homeDir]
 * @returns {{ synced: boolean, reason?: string, mcpPath?: string }}
 */
export function ensureAntigravityMcpSynced(pluginRoot, homeDir = os.homedir()) {
  if (!isAntigravityConfigPresent(homeDir)) return { synced: false, reason: 'absent' }
  const cfgDir = getGeminiConfigDir(homeDir)
  const hooksPath = path.join(cfgDir, 'hooks.json')
  const rulePath = path.join(cfgDir, 'rules', RULE_FILENAME)
  const mcpPath = path.join(cfgDir, 'mcp_config.json')
  if (!fs.existsSync(hooksPath) || !fs.existsSync(rulePath)) return { synced: false, reason: 'not-installed' }
  const hooksParsed = readJsonFileSafe(hooksPath)
  if (!hooksParsed || typeof hooksParsed !== 'object' || !hooksParsed[HOOK_KEY]) {
    return { synced: false, reason: 'not-installed' }
  }
  const expected = buildAntigravityMcpSpec(pluginRoot)
  const tx = new FileTransaction()
  let mcpObj = {}
  if (tx.exists(mcpPath)) {
    const rawMcp = tx.read(mcpPath)
    try {
      mcpObj = rawMcp.trim() ? JSON.parse(rawMcp) : {}
    } catch {
      throw new Error('Existing ~/.gemini/config/mcp_config.json is invalid JSON; aborting safe merge.')
    }
  }
  requireObject(mcpObj, mcpPath)
  if (mcpObj.mcpServers !== undefined) {
    requireObject(mcpObj.mcpServers, `${mcpPath}#mcpServers`)
  }
  const existing = mcpObj.mcpServers?.[HOOK_KEY]
  if (
    existing &&
    typeof existing === 'object' &&
    existing.command === expected.command &&
    Array.isArray(existing.args) &&
    existing.args.length === 1 &&
    existing.args[0] === expected.args[0] &&
    existing.disabled === false
  ) {
    return { synced: false, reason: 'up-to-date' }
  }
  mcpObj.mcpServers = { ...(mcpObj.mcpServers || {}), [HOOK_KEY]: expected }
  tx.write(mcpPath, `${JSON.stringify(mcpObj, null, 2)}\n`)
  tx.commit()
  return { synced: true, mcpPath }
}

function updateAntigravityIntegration(opts, homeDir) {
  const tx = opts.transaction
  const cfgDir = getGeminiConfigDir(homeDir)
  const hooksPath = path.join(cfgDir, 'hooks.json')
  const rulesDir = path.join(cfgDir, 'rules')
  const rulePath = path.join(rulesDir, RULE_FILENAME)
  const mcpPath = path.join(cfgDir, 'mcp_config.json')

  let hooksObj = {}
  if (tx.exists(hooksPath)) {
    const raw = tx.read(hooksPath)
    try {
      hooksObj = raw.trim() ? JSON.parse(raw) : {}
    } catch {
      throw new Error('Existing ~/.gemini/config/hooks.json is invalid JSON; aborting safe merge.')
    }

  }

  requireObject(hooksObj, hooksPath)

  let mcpObj = {}
  if (tx.exists(mcpPath)) {
    const rawMcp = tx.read(mcpPath)
    try {
      mcpObj = rawMcp.trim() ? JSON.parse(rawMcp) : {}
    } catch {
      throw new Error('Existing ~/.gemini/config/mcp_config.json is invalid JSON; aborting safe merge.')
    }
  }
  requireObject(mcpObj, mcpPath)
  if (mcpObj.mcpServers !== undefined) {
    requireObject(mcpObj.mcpServers, `${mcpPath}#mcpServers`)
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
    tx.write(hooksPath, `${JSON.stringify(hooksObj, null, 2)}\n`)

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
    tx.write(rulePath, `${ruleContent}\n`)

    mcpObj.mcpServers = {
      ...(mcpObj.mcpServers || {}),
      [HOOK_KEY]: buildAntigravityMcpSpec(opts.pluginRoot)
    }
    tx.write(mcpPath, `${JSON.stringify(mcpObj, null, 2)}\n`)
  } else {
    if (hooksObj && typeof hooksObj === 'object' && HOOK_KEY in hooksObj) {
      delete hooksObj[HOOK_KEY]
      tx.write(hooksPath, `${JSON.stringify(hooksObj, null, 2)}\n`)
    }
    if (tx.exists(rulePath)) {
      tx.remove(rulePath)
    }
    if (mcpObj.mcpServers && typeof mcpObj.mcpServers === 'object' && HOOK_KEY in mcpObj.mcpServers) {
      delete mcpObj.mcpServers[HOOK_KEY]
      tx.write(mcpPath, `${JSON.stringify(mcpObj, null, 2)}\n`)
    }
  }
}
