import { execFile, spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import type { OrcaWorkerApi } from 'orca/worker'
import { AGENT_CATALOG } from '../core/agents/catalog.mjs'
import { classifyAndRankDeliverables, type ClassifiedDeliverable } from '../core/classifier.mjs'
import { collectDeliverableTurnGroups, isBotWorkspace, normalizePathKey, scanWorkspaceFiles } from '../core/collector.mjs'
import { getActiveSessionInfo, watchActiveSession } from '../core/orca-state.mjs'
import {
  KNOWN_INTEGRATION_AGENTS,
  ensureAntigravityMcpSynced,
  getDeliverablesIndexDir,
  getIntegrationStatus,
  readGlobalPrefs,
  setAgentIntegrationEnabled,
  setChatIntegrationEnabled,
  writeGlobalPrefs
} from '../core/hook-installer.mjs'
import { OrcaIconThemeResolver } from '../core/icon-theme.mjs'
import { atomicWrite, FileTransaction } from '../core/file-transaction.mjs'
import type {
  CardSize,
  DeliverablesSnapshot,
  DeliverableViewItem,
  FilenameClickMode,
  HistoryTurnGroup,
  OpenErrorCode,
  OpenMode,
  PanelSettingsState,
  PluginLanguage,
  PluginThemeMode
} from '../shared/protocol'

const execFileAsync = promisify(execFile)
const PLUGIN_ID = 'deliverables-radar'
const PANEL_ID = 'deliverables-radar'
const STATUS_ITEM_ID = 'deliverables-count'
const BUSY_AGENT_STATES = new Set(['running', 'busy', 'working', 'thinking', 'streaming', 'tool_calling'])
const COMPLETED_AGENT_STATES = new Set(['done', 'waiting', 'idle', 'completed'])

interface WorkerSettings extends PanelSettingsState {
  includeArchivedVersions: boolean
  maxCards: number
  extraExcludedGlobs: string[]
  scanAgySessions: boolean
  agentEnabled: Record<string, boolean>
}

function getPluginRoot(): string {
  try {
    return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
  } catch {
    return process.cwd()
  }
}

let orcaInstalledAgentsCache: { atMs: number; ids: string[] | null } | null = null

function parseOrcaCliJson(stdout: string): Record<string, unknown> {
  return JSON.parse(String(stdout || '').replace(/^\uFEFF/, '').trim()) as Record<string, unknown>
}

function getBundledCliPaths(): string[] {
  const paths: string[] = []
  const resourcesCandidates = [
    (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath,
    path.resolve(path.dirname(process.execPath), process.platform === 'darwin' ? '../Resources' : 'resources'),
    process.platform === 'win32' && process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'Programs', 'orca', 'resources')
      : null,
    process.platform === 'darwin' ? '/Applications/Orca.app/Contents/Resources' : null
  ].filter((p): p is string => Boolean(p))
  for (const resDir of resourcesCandidates) {
    const entry = path.join(resDir, 'app.asar.unpacked', 'out', 'cli', 'index.js')
    if (fs.existsSync(entry)) paths.push(entry)
  }
  return [...new Set(paths)]
}

async function getOrcaInstalledAgentIds(): Promise<string[] | null> {
  const now = Date.now()
  const ttl = orcaInstalledAgentsCache?.ids ? 30000 : 8000
  if (orcaInstalledAgentsCache && now - orcaInstalledAgentsCache.atMs < ttl) {
    return orcaInstalledAgentsCache.ids
  }
  let ids: string[] | null = null
  try {
    const res = (await runOrcaCli(['agent', 'installed'])) as { agents?: Array<{ id?: unknown }> }
    if (Array.isArray(res?.agents)) {
      ids = res.agents.map((a) => String(a?.id || '')).filter(Boolean)
    }
  } catch {
    // fall through to external CLI binary candidates
  }
  if (!ids) {
    const candidates = [
      process.env.ORCA_CLI_COMMAND,
      process.platform === 'win32' && process.env.LOCALAPPDATA
        ? path.join(process.env.LOCALAPPDATA, 'Programs', 'orca', 'resources', 'bin', 'orca.exe')
        : null,
      'orca',
      process.platform === 'win32' ? 'orca.exe' : null
    ].filter((c): c is string => Boolean(c))
    for (const cmd of candidates) {
      try {
        const { stdout } = await execFileAsync(cmd, ['agent', 'installed', '--json'], {
          timeout: 5000,
          windowsHide: true,
          maxBuffer: 2 * 1024 * 1024
        })
        const parsed = parseOrcaCliJson(stdout) as { result?: { agents?: Array<{ id?: unknown }> } }
        const agents = parsed?.result?.agents
        if (Array.isArray(agents)) {
          ids = agents.map((a) => String(a?.id || '')).filter(Boolean)
          break
        }
      } catch {
        // try next candidate
      }
    }
  }
  orcaInstalledAgentsCache = { atMs: now, ids }
  return ids
}

function isAgentFeatureEnabled(
  agentId: string,
  agentEnabled: Record<string, boolean>,
  installedAgents: string[] = []
): boolean {
  if (typeof agentEnabled[agentId] === 'boolean') {
    return agentEnabled[agentId]
  }
  return installedAgents.includes(agentId)
}

function getAgentDisplayLabel(agentId: string): string {
  const entry = AGENT_CATALOG.find((a) => a.id === agentId)
  return entry?.label || agentId
}

async function getHostIntegrationStatus(
  agentEnabled: Record<string, boolean> = {}
): Promise<DeliverablesSnapshot['integration']> {
  const home = os.homedir()
  const available = await getOrcaInstalledAgentIds()
  const status = getIntegrationStatus(home, available)
  const installed = status.installedAgents || []
  const enabledAgents = KNOWN_INTEGRATION_AGENTS.filter((id) =>
    isAgentFeatureEnabled(id, agentEnabled, installed)
  )
  return { ...status, enabledAgents }
}

function normalizeAgentEnabledMap(raw: unknown): Record<string, boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, boolean> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'boolean' && KNOWN_INTEGRATION_AGENTS.includes(k)) {
      out[k] = v
    }
  }
  return out
}

const SUPPORTED_LANGUAGES = new Set([
  'zh-CN',
  'zh-TW',
  'en',
  'ja',
  'ko',
  'fr',
  'de',
  'es'
])

const STATUS_BAR_I18N: Record<
  string,
  {
    label: string
    offLabel: string
    offTip: (name: string) => string
    emptyTip: string
    curWord: string
    histWord: string
  }
> = {
  'zh-CN': {
    label: '交付物',
    offLabel: '交付物 (已关闭)',
    offTip: (name) => `已为 ${name} 关闭交付物雷达`,
    emptyTip: '交付物 — 暂无交付物',
    curWord: '当前',
    histWord: '历史'
  },
  'zh-TW': {
    label: '交付物',
    offLabel: '交付物 (已關閉)',
    offTip: (name) => `已為 ${name} 關閉交付物雷達`,
    emptyTip: '交付物 — 尚無交付物',
    curWord: '目前',
    histWord: '歷史'
  },
  en: {
    label: 'Deliverables',
    offLabel: 'Deliverables (Off)',
    offTip: (name) => `Deliverables Radar is turned off for ${name}`,
    emptyTip: 'Deliverables — No deliverables yet',
    curWord: 'current',
    histWord: 'history'
  },
  ja: {
    label: '成果物',
    offLabel: '成果物 (オフ)',
    offTip: (name) => `${name} の成果物レーダーは無効です`,
    emptyTip: '成果物 — まだありません',
    curWord: '現在',
    histWord: '履歴'
  },
  ko: {
    label: '산출물',
    offLabel: '산출물 (꺼짐)',
    offTip: (name) => `${name}에 대해 Deliverables Radar가 꺼져 있습니다`,
    emptyTip: '산출물 — 아직 없음',
    curWord: '현재',
    histWord: '기록'
  },
  fr: {
    label: 'Livrables',
    offLabel: 'Livrables (Désactivé)',
    offTip: (name) => `Deliverables Radar est désactivé pour ${name}`,
    emptyTip: 'Livrables — Aucun livrable',
    curWord: 'actuel',
    histWord: 'historique'
  },
  de: {
    label: 'Ergebnisse',
    offLabel: 'Ergebnisse (Aus)',
    offTip: (name) => `Deliverables Radar ist für ${name} deaktiviert`,
    emptyTip: 'Ergebnisse — Noch keine vorhanden',
    curWord: 'aktuell',
    histWord: 'Verlauf'
  },
  es: {
    label: 'Entregables',
    offLabel: 'Entregables (Apagado)',
    offTip: (name) => `Deliverables Radar está desactivado para ${name}`,
    emptyTip: 'Entregables — Sin elementos aún',
    curWord: 'actual',
    histWord: 'historial'
  }
}

function resolveWorkerLang(lang: PluginLanguage): string {
  if (lang !== 'auto' && SUPPORTED_LANGUAGES.has(lang)) return lang
  const sys = String(process.env.LC_ALL || process.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale || 'zh-CN')
  if (/^zh[-_](?:hant|tw|hk|mo)/i.test(sys)) return 'zh-TW'
  if (/^zh/i.test(sys)) return 'zh-CN'
  if (/^ja/i.test(sys)) return 'ja'
  if (/^ko/i.test(sys)) return 'ko'
  if (/^fr/i.test(sys)) return 'fr'
  if (/^de/i.test(sys)) return 'de'
  if (/^es/i.test(sys)) return 'es'
  return 'en'
}

function normalizeSettings(raw: Record<string, unknown> = {}): WorkerSettings {
  const maxCards = Number(raw.maxCards)
  const rawLang = String(raw.language || 'auto')
  const language: PluginLanguage = SUPPORTED_LANGUAGES.has(rawLang) ? (rawLang as PluginLanguage) : 'auto'
  const themeMode: PluginThemeMode =
    raw.themeMode === 'light' || raw.themeMode === 'dark' ? raw.themeMode : 'auto'
  const cardSize: CardSize =
    raw.cardSize === 'compact' || raw.cardSize === 'large' ? raw.cardSize : 'medium'
  const rawChatMax = raw.chatCardMaxItems
  const parsedChatMax = rawChatMax === undefined || rawChatMax === null || rawChatMax === '' ? NaN : Number(rawChatMax)
  const chatCardMaxItems = !Number.isFinite(parsedChatMax)
    ? 5
    : parsedChatMax <= 0
      ? 0
      : Math.min(200, Math.round(parsedChatMax))
  const filenameClickMode: FilenameClickMode =
    raw.filenameClickMode === 'orca' ? 'orca' : 'system'
  const extraRaw = typeof raw.extraExcludedGlobs === 'string' ? raw.extraExcludedGlobs : ''
  return {
    filterProcessDeliverables:
      raw.filterProcessDeliverables !== undefined
        ? raw.filterProcessDeliverables !== false
        : raw.showOtherDeliverables !== undefined
          ? raw.showOtherDeliverables !== true
          : true,
    language,
    themeMode,
    cardSize,
    chatCardMaxItems,
    filenameClickMode,
    includeArchivedVersions: raw.includeArchivedVersions === true,
    maxCards: Number.isFinite(maxCards) && maxCards > 0 ? Math.min(maxCards, 50) : 16,
    extraExcludedGlobs: [...new Set([
      ...extraRaw.split(',').map((s) => s.trim()).filter(Boolean),
      ...(Array.isArray(raw.ignoredFiles) ? raw.ignoredFiles.filter((s): s is string => typeof s === 'string' && Boolean(s)) : [])
    ])],
    scanAgySessions: raw.scanAgySessions !== false,
    agentEnabled: normalizeAgentEnabledMap(raw.agentEnabled)
  }
}

async function resolveActiveAgentId(
  orca: OrcaWorkerApi,
  workspaceId: string | null,
  activeSession: ReturnType<typeof getActiveSessionInfo>
): Promise<string | null> {
  if (activeSession?.provider) return String(activeSession.provider).toLowerCase()
  if (activeSession?.ptyId && workspaceId && orca.host.has('agents.list')) {
    try {
      const res = await orca.host.call('agents.list', { workspaceId })
      const match = (res?.agents || []).find((a) => a.terminalId && a.terminalId === activeSession.ptyId)
      if (match?.agent) return String(match.agent).toLowerCase()
    } catch {
      // ignore
    }
  }
  if (activeSession?.launchAgent) return String(activeSession.launchAgent).toLowerCase()
  return null
}

function computeDeliverablesSignature(current: DeliverableViewItem[], history: DeliverableViewItem[]): string {
  const c = current.map((d) => `${d.absPath}:${d.mtimeMs}`).join('|')
  const h = history.map((d) => `${d.absPath}:${d.mtimeMs}`).join('|')
  return `${c}||${h}`
}

function formatTurnLabel(raw: string): string {
  const clean = String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`>#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!clean) return ''
  return clean.length > 240 ? `${clean.slice(0, 237)}...` : clean
}

async function getPreferredSessionIds(orca: OrcaWorkerApi, workspaceId: string | null): Promise<string[]> {
  if (!orca.host.has('agents.list')) return []
  try {
    const res = await orca.host.call('agents.list', workspaceId ? { workspaceId } : undefined)
    return (res?.agents || [])
      .filter((a) => Boolean(a.sessionId))
      .sort((a, b) => (Number(b.stateStartedAt) || 0) - (Number(a.stateStartedAt) || 0))
      .map((a) => String(a.sessionId))
  } catch {
    return []
  }
}

async function isWorkspaceAgentWorking(orca: OrcaWorkerApi, workspaceId: string | null): Promise<boolean> {
  if (!workspaceId || !orca.host.has('agents.list')) return false
  try {
    const res = await orca.host.call('agents.list', { workspaceId })
    return (res?.agents || []).some((a) => a.state === 'working')
  } catch {
    return false
  }
}

async function resolveWorkspaceTarget(
  orca: OrcaWorkerApi,
  requestedWorkspaceId?: string
): Promise<{ workspaceId: string | null; workspaceName: string; workspacePath: string | null }> {
  let ctx: { workspaceId?: string; displayName: string } | null = null
  try {
    ctx = await orca.host.call('workspace.readContext')
  } catch {
    ctx = null
  }
  const targetId = requestedWorkspaceId || ctx?.workspaceId || null
  let workspaceName = ctx?.displayName || 'Workspace'
  let workspacePath: string | null = null

  if (targetId) {
    try {
      const listRes = await orca.host.call('workspace.list')
      const match = (listRes?.workspaces || []).find((w) => w.id === targetId)
      if (match) {
        workspaceName = match.name || workspaceName
        if (match.path && (!match.hostId || match.hostId === 'local')) {
          workspacePath = match.path
        }
      }
    } catch {
      // workspace.list might be absent in minimal test hosts
    }
  }

  return { workspaceId: targetId, workspaceName, workspacePath }
}

function workspaceIndexPath(workspacePath: string): string {
  const dir = getDeliverablesIndexDir(os.homedir())
  const hash = crypto.createHash('sha1').update(path.resolve(workspacePath)).digest('hex').slice(0, 12)
  return path.join(dir, `${hash}.json`)
}

function writeWorkspaceIndex(workspacePath: string, snapshot: DeliverablesSnapshot): void {
  try {
    const file = workspaceIndexPath(workspacePath)
    atomicWrite(file, JSON.stringify(snapshot))
  } catch {
    // ignore
  }
}

function readWorkspaceIndex(workspacePath: string): DeliverablesSnapshot | null {
  try {
    const file = workspaceIndexPath(workspacePath)
    if (!fs.existsSync(file)) return null
    const snapshot = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!snapshot || snapshot.workspacePath !== workspacePath || typeof snapshot.turnKey !== 'string' ||
      !Array.isArray(snapshot.deliverables) || !Array.isArray(snapshot.historyDeliverables)) return null
    const items = [...snapshot.deliverables, ...snapshot.historyDeliverables]
    if (!items.every((item) => item && typeof item.absPath === 'string' && path.isAbsolute(item.absPath) &&
      typeof item.name === 'string' && typeof item.relPath === 'string' && typeof item.iconKey === 'string')) return null
    // Disk indexes retain paths, never trusted markup from a previous process.
    return { ...snapshot, icons: {} } as DeliverablesSnapshot
  } catch {
    return null
  }
}

function isInsideDir(baseDir: string, targetPath: string): boolean {
  const rel = path.relative(baseDir, targetPath)
  return Boolean(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
}

function isInsideWorkspace(workspacePath: string | null, absPath: string): boolean {
  if (!workspacePath) return false
  const resolvedWs = path.resolve(workspacePath)
  const resolvedTarget = path.resolve(absPath)
  if (!isInsideDir(resolvedWs, resolvedTarget)) return false
  try {
    if (fs.existsSync(resolvedWs) && fs.existsSync(resolvedTarget)) {
      return isInsideDir(fs.realpathSync(resolvedWs), fs.realpathSync(resolvedTarget))
    }
  } catch {
    return false
  }
  return true
}

/**
 * Open a file using the OS default application (Win32 ShellExecute via ProcessStartInfo, macOS open, Linux xdg-open).
 */
export async function openWithOsDefault(
  absPath: string
): Promise<{ ok: boolean; message?: string; errorCode?: OpenErrorCode }> {
  if (process.platform === 'win32') {
    const script = [
      '$psi = New-Object System.Diagnostics.ProcessStartInfo',
      '$psi.FileName = $env:ORCA_DR_TARGET',
      '$psi.UseShellExecute = $true',
      '[System.Diagnostics.Process]::Start($psi) | Out-Null'
    ].join('; ')
    try {
      await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', script],
        {
          windowsHide: true,
          timeout: 8000,
          env: { ...process.env, ORCA_DR_TARGET: absPath }
        }
      )
      return { ok: true }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (/no application is associated|没有关联/i.test(msg)) {
        return {
          ok: false,
          errorCode: 'no_default_app',
          message: '系统未设置该文件类型的默认应用，请使用「Orca内打开」'
        }
      }
      return { ok: false, errorCode: 'open_system_failed', message: `默认应用打开失败: ${msg}` }
    }
  }

  const cmd = process.platform === 'darwin' ? 'open' : 'xdg-open'
  try {
    await execFileAsync(cmd, [absPath], { timeout: 8000 })
    return { ok: true }
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * Reveal and highlight the file in the OS file manager (Explorer on Windows, Finder on macOS).
 */
export async function revealInFileManager(absPath: string): Promise<{ ok: boolean; message?: string }> {
  if (process.platform === 'win32') {
    const isDir = fs.existsSync(absPath) && fs.statSync(absPath).isDirectory()
    const arg = isDir ? `"${absPath}"` : `/select,"${absPath}"`
    try {
      const child = spawn('explorer.exe', [arg], {
        windowsVerbatimArguments: true,
        windowsHide: false,
        detached: true,
        stdio: 'ignore'
      })
      child.unref()
      return { ok: true }
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) }
    }
  }

  if (process.platform === 'darwin') {
    try {
      await execFileAsync('open', ['-R', absPath], { timeout: 8000 })
      return { ok: true }
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) }
    }
  }

  try {
    await execFileAsync('xdg-open', [path.dirname(absPath)], { timeout: 8000 })
    return { ok: true }
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) }
  }
}

function copyTextToClipboard(text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (process.platform === 'win32') {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', 'Set-Clipboard -Value $env:ORCA_DR_CLIP'],
        { windowsHide: true, env: { ...process.env, ORCA_DR_CLIP: text } },
        (err) => (err ? reject(err) : resolve())
      )
      return
    }
    const cmd = process.platform === 'darwin' ? 'pbcopy' : 'xclip'
    const args = process.platform === 'darwin' ? [] : ['-selection', 'clipboard']
    const child = spawn(cmd, args, { stdio: ['pipe', 'ignore', 'ignore'] })
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`clipboard exit ${code}`))))
    child.stdin.write(text)
    child.stdin.end()
  })
}

async function runOrcaCli(args: string[]): Promise<unknown> {
  const bundledEntry = getBundledCliPaths()[0]
  if (bundledEntry) {
    const isNodeBinary = path.basename(process.execPath).toLowerCase().startsWith('node')
    const { stdout } = await execFileAsync(process.execPath, [bundledEntry, ...args, '--json'], {
      timeout: 8000,
      windowsHide: true,
      env: isNodeBinary ? process.env : { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
    })
    return parseOrcaCliJson(stdout).result
  }
  const binary = process.env.ORCA_CLI_COMMAND || (process.platform === 'linux' ? 'orca-ide' : 'orca')
  const { stdout } = await execFileAsync(binary, [...args, '--json'], {
    timeout: 8000,
    windowsHide: true
  })
  return parseOrcaCliJson(stdout).result
}

async function openSidebarPanel(): Promise<void> {
  try {
    const root = getPluginRoot()
    const res = (await runOrcaCli(['plugin', 'list'])) as {
      plugins?: Array<{ pluginKey?: string; isDev?: boolean; source?: { path?: string } }>
    }
    const candidates = (res?.plugins || []).filter((p) => p.pluginKey?.endsWith(`.${PLUGIN_ID}`))
    const devMatch = candidates.find((p) => {
      if (!p.isDev || !p.source?.path) return false
      try {
        return fs.realpathSync(p.source.path) === fs.realpathSync(root)
      } catch {
        return false
      }
    })
    const pluginKey = devMatch?.pluginKey || candidates[0]?.pluginKey || `local.${PLUGIN_ID}`
    await runOrcaCli(['plugin', 'open', pluginKey, '--panel', PANEL_ID])
  } catch {
    // ignore if CLI unavailable
  }
}

let activeCleanup: (() => void) | null = null

export function deactivate(): void {
  if (activeCleanup) {
    try {
      activeCleanup()
    } catch {
      // ignore cleanup failures during shutdown
    }
    activeCleanup = null
  }
}

export default function activate(orca: OrcaWorkerApi): void {
  deactivate()
  const iconResolver = new OrcaIconThemeResolver()
  let latestSnapshot: DeliverablesSnapshot | null = null
  let scanGeneration = 0
  const workerId = crypto.randomUUID()
  let integrationUpdate: Promise<void> = Promise.resolve()
  function withIntegrationUpdate<T>(update: () => Promise<T>): Promise<T> {
    const result = integrationUpdate.then(update)
    integrationUpdate = result.then(() => {}, () => {})
    return result
  }
  let legacyAntigravitySyncDone = false
  async function ensureLegacyAntigravityMcpOnce(agentEnabled: Record<string, boolean>) {
    if (legacyAntigravitySyncDone) return
    if (agentEnabled.antigravity === false) {
      legacyAntigravitySyncDone = true
      return
    }
    const home = os.homedir()
    const initial = getIntegrationStatus(home)
    if (!(initial.agyHookInstalled && initial.ruleInstalled && !initial.agyMcpInstalled)) {
      legacyAntigravitySyncDone = true
      return
    }
    await withIntegrationUpdate(async () => {
      if (legacyAntigravitySyncDone) return
      legacyAntigravitySyncDone = true
      const available = await getOrcaInstalledAgentIds()
      if (!available?.includes('antigravity')) return
      const current = getIntegrationStatus(home, available)
      if (current.agyHookInstalled && current.ruleInstalled && !current.agyMcpInstalled) {
        try {
          ensureAntigravityMcpSynced(getPluginRoot(), home)
        } catch {
          // ignore read-only or invalid user JSON during background sync
        }
      }
    })
  }
  function postSnapshot(snapshot: DeliverablesSnapshot) {
    if (!snapshot.stale && snapshot.generation === scanGeneration) orca.panels.post('deliverables.updated', snapshot)
  }
  let lastThemeMode: 'light' | 'dark' = 'dark'
  const fallbackPinnedStore = new Map<string, string[]>()
  const fallbackBotSeenStore = new Map<string, number>()

  async function readPinnedFilesForWorkspace(workspacePath: string | null): Promise<string[]> {
    if (!workspacePath) return []
    const wsKey = normalizePathKey(workspacePath)
    try {
      const stored = await orca.storage?.get('pinnedByWorkspace')
      if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
        const list = (stored as Record<string, unknown>)[wsKey]
        if (Array.isArray(list)) return list.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      }
    } catch {
      // fall through to memory store
    }
    return fallbackPinnedStore.get(wsKey) || []
  }

  async function writePinnedFilesForWorkspace(workspacePath: string, files: string[]): Promise<void> {
    const wsKey = normalizePathKey(workspacePath)
    const deduped: string[] = []
    const seen = new Set<string>()
    for (const f of files) {
      const trimmed = String(f || '').trim()
      if (!trimmed) continue
      const k = normalizePathKey(trimmed)
      if (seen.has(k)) continue
      seen.add(k)
      deduped.push(path.resolve(trimmed))
      if (deduped.length >= 20) break
    }
    fallbackPinnedStore.set(wsKey, deduped)
    try {
      const prev = await orca.storage?.get('pinnedByWorkspace')
      const next: Record<string, string[]> =
        prev && typeof prev === 'object' && !Array.isArray(prev)
          ? { ...(prev as Record<string, string[]>) }
          : {}
      next[wsKey] = deduped
      await orca.storage?.set('pinnedByWorkspace', next)
    } catch {
      // ignore storage errors in limited hosts
    }
  }

  async function readBotLastSeen(workspacePath: string | null): Promise<number> {
    if (!workspacePath) return 0
    const wsKey = normalizePathKey(workspacePath)
    try {
      const stored = await orca.storage?.get('botLastSeenByWorkspace')
      if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
        const ts = Number((stored as Record<string, unknown>)[wsKey])
        if (Number.isFinite(ts) && ts > 0) return ts
      }
    } catch {
      // fall through
    }
    return fallbackBotSeenStore.get(wsKey) || 0
  }

  async function writeBotLastSeen(workspacePath: string, ts: number): Promise<void> {
    const wsKey = normalizePathKey(workspacePath)
    fallbackBotSeenStore.set(wsKey, ts)
    try {
      const prev = await orca.storage?.get('botLastSeenByWorkspace')
      const next: Record<string, number> =
        prev && typeof prev === 'object' && !Array.isArray(prev)
          ? { ...(prev as Record<string, number>) }
          : {}
      next[wsKey] = ts
      await orca.storage?.set('botLastSeenByWorkspace', next)
    } catch {
      // ignore storage errors
    }
  }

  // Public Host API adapter hook: Orca 1.4.314+ exposes agent.status / agent.listSessions
  // but not focused tab identity yet. Prefer public Host API when SQLite active-tab info is unavailable.
  async function resolveActiveSessionWithHostFallback(workspaceId: string | null) {
    const direct = getActiveSessionInfo(workspaceId, { home: os.homedir(), bypassCache: true })
    if (direct) return direct
    if (!workspaceId || !orca.host.has('agent.status')) return null
    try {
      const callHost = orca.host.call as (method: string, params?: unknown) => Promise<unknown>
      const status = (await callHost('agent.status', { workspaceId })) as {
        agents?: Array<{ terminalId?: string | null; agent?: string | null; state?: string; sessionId?: string | null }>
      }
      const agents = Array.isArray(status?.agents) ? status.agents : []
      const working = agents.filter((a) => a && a.sessionId && a.state === 'working')
      const picked = working.length === 1 ? working[0] : agents.length === 1 && agents[0]?.sessionId ? agents[0] : null
      if (picked?.sessionId) {
        return {
          tabId: picked.terminalId || `host:${picked.sessionId}`,
          provider: picked.agent || null,
          providerSessionId: picked.sessionId,
          key: `host:${picked.agent || ''}:${picked.sessionId}`
        }
      }
    } catch {
      // ignore when host lacks workspaceId param or rejects
    }
    return null
  }

  const MAX_CONFIRMED_CACHE = 24
  const confirmedByWorkspace = new Map<string, { snapshot: DeliverablesSnapshot; signature: string }>()
  function setConfirmedCache(key: string, entry: { snapshot: DeliverablesSnapshot; signature: string }) {
    if (confirmedByWorkspace.has(key)) confirmedByWorkspace.delete(key)
    confirmedByWorkspace.set(key, entry)
    while (confirmedByWorkspace.size > MAX_CONFIRMED_CACHE) {
      const oldest = confirmedByWorkspace.keys().next().value
      if (oldest === undefined) break
      confirmedByWorkspace.delete(oldest)
    }
  }
  let internalSettingsWriteDepth = 0
  async function withInternalSettingsWrite<T>(fn: () => Promise<T>): Promise<T> {
    internalSettingsWriteDepth += 1
    try {
      return await fn()
    } finally {
      internalSettingsWriteDepth = Math.max(0, internalSettingsWriteDepth - 1)
    }
  }
  let cachedPollWorkspaceId: string | null = null
  let watchedWorkspaceId: string | null = null
  let watchedSignature = ''
  let stopSessionWatch: (() => void) | null = null

  const stopWatcher = () => {
    if (stopSessionWatch) {
      try {
        stopSessionWatch()
      } catch {
        // ignore
      }
      stopSessionWatch = null
    }
    watchedWorkspaceId = null
  }
  activeCleanup = stopWatcher

  function ensureSessionWatcher(workspaceId: string | null | undefined, currentSignature: string) {
    if (!workspaceId) return
    watchedSignature = currentSignature
    if (watchedWorkspaceId === workspaceId) return
    stopWatcher()
    watchedWorkspaceId = workspaceId
    stopSessionWatch = watchActiveSession(workspaceId, () => {
      const info = getActiveSessionInfo(workspaceId, { home: os.homedir(), bypassCache: true })
      const nextSig = info?.key || ''
      if (!nextSig || nextSig === watchedSignature) return
      watchedSignature = nextSig
      orca.panels.post('deliverables.sessionSwitch', { signature: nextSig })
    })
  }

  function sameStringArray(a: string[], b: string[]): boolean {
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] !== b[i]) return false
    }
    return true
  }

  function syncGlobalPrefs(
    settings: Pick<
      WorkerSettings,
      'language' | 'themeMode' | 'chatCardMaxItems' | 'extraExcludedGlobs' | 'filterProcessDeliverables' | 'includeArchivedVersions'
    >
  ) {
    try {
      const home = os.homedir()
      const current = readGlobalPrefs(home)
      if (
        current.language !== settings.language ||
        current.themeMode !== settings.themeMode ||
        current.chatCardMaxItems !== settings.chatCardMaxItems ||
        !sameStringArray(current.extraExcludedGlobs || [], settings.extraExcludedGlobs || []) ||
        current.filterProcessDeliverables !== settings.filterProcessDeliverables ||
        current.includeArchivedVersions !== settings.includeArchivedVersions
      ) {
        writeGlobalPrefs(
          {
            language: settings.language,
            themeMode: settings.themeMode,
            chatCardMaxItems: settings.chatCardMaxItems,
            extraExcludedGlobs: settings.extraExcludedGlobs,
            filterProcessDeliverables: settings.filterProcessDeliverables,
            includeArchivedVersions: settings.includeArchivedVersions
          },
          home
        )
      }
    } catch {
      // Never let a corrupted/read-only prefs.json break workspace scanning.
    }
  }
  const busyWorkspaces = new Set<string>()

  function attachIcons(
    items: ClassifiedDeliverable[],
    themeMode: 'light' | 'dark',
    iconMap: Record<string, string>
  ): DeliverableViewItem[] {
    return items.map((item) => {
      const resolved = iconResolver.resolveFileIcon(item.name, item.ext, themeMode)
      if (!iconMap[resolved.key]) {
        iconMap[resolved.key] = resolved.svg
      }
      return { ...item, iconKey: resolved.key }
    })
  }

  async function scanWorkspace(
    requestedWorkspaceId?: string,
    themeMode: 'light' | 'dark' = lastThemeMode,
    options: { forceRefresh?: boolean; notifyOnDiff?: boolean } = {}
  ): Promise<DeliverablesSnapshot> {
    const generation = ++scanGeneration
    async function finish(snapshot: DeliverablesSnapshot, persist = false): Promise<DeliverablesSnapshot> {
      const current = getActiveSessionInfo(snapshot.workspaceId, { home: os.homedir(), bypassCache: true })
      const signatureMismatch =
        Boolean(snapshot.workspacePath) &&
        (current?.key || '') !== (snapshot.sessionSignature || '')
      if (generation !== scanGeneration || signatureMismatch) {
        return { ...snapshot, generation, workerId, stale: true }
      }
      snapshot = { ...snapshot, generation, workerId }
      latestSnapshot = snapshot
      cachedPollWorkspaceId = snapshot.workspaceId
      if (persist && snapshot.workspacePath) {
        const key = `${snapshot.workspaceId || snapshot.workspacePath}|${snapshot.sessionSignature || ''}`
        setConfirmedCache(key, { snapshot, signature: computeDeliverablesSignature(snapshot.deliverables, snapshot.historyDeliverables) })
        writeWorkspaceIndex(snapshot.workspacePath, snapshot)
      }
      await updateStatusBar(snapshot)
      return generation === scanGeneration ? snapshot : { ...snapshot, stale: true }
    }
    lastThemeMode = themeMode
    const rawSettings = await orca.settings.get().catch(() => ({}))
    const settings = normalizeSettings(rawSettings as Record<string, unknown>)
    syncGlobalPrefs(settings)
    const effectiveTheme: 'light' | 'dark' =
      settings.themeMode === 'light' || settings.themeMode === 'dark' ? settings.themeMode : themeMode
    const panelSettings: PanelSettingsState = {
      filterProcessDeliverables: settings.filterProcessDeliverables,
      language: settings.language,
      themeMode: settings.themeMode,
      cardSize: settings.cardSize,
      chatCardMaxItems: settings.chatCardMaxItems,
      extraExcludedGlobs: settings.extraExcludedGlobs,
      filenameClickMode: settings.filenameClickMode
    }
    const target = await resolveWorkspaceTarget(orca, requestedWorkspaceId)
    await ensureLegacyAntigravityMcpOnce(settings.agentEnabled)
    const integration = await getHostIntegrationStatus(settings.agentEnabled)

    if (!target.workspacePath || !fs.existsSync(target.workspacePath)) {
      const emptyActiveSession = getActiveSessionInfo(target.workspaceId, { home: os.homedir(), bypassCache: true })
      const empty: DeliverablesSnapshot = {
        workspaceId: target.workspaceId,
        workspaceName: target.workspaceName,
        workspacePath: target.workspacePath,
        intent: 'general',
        turnScope: 'empty',
        userPrompt: '',
        conversationId: null,
        deliverables: [],
        historyDeliverables: [],
        historyGroups: [],
        others: [],
        otherCount: 0,
        icons: {},
        settings: panelSettings,
        integration,
        updatedAtMs: Date.now(),
        sessionSignature: emptyActiveSession?.key || ''
      }
      return finish(empty)
    }

    const wsKey = target.workspaceId || target.workspacePath
    const activeSession = await resolveActiveSessionWithHostFallback(target.workspaceId)
    if (generation === scanGeneration) ensureSessionWatcher(target.workspaceId, activeSession?.key || '')
    const sessionSignature = activeSession?.key || ''
    const activeAgentId = await resolveActiveAgentId(orca, target.workspaceId, activeSession)
    if (
      activeAgentId &&
      KNOWN_INTEGRATION_AGENTS.includes(activeAgentId) &&
      !isAgentFeatureEnabled(activeAgentId, settings.agentEnabled, integration.installedAgents || [])
    ) {
      const disabledSnap: DeliverablesSnapshot = {
        workspaceId: target.workspaceId,
        workspaceName: target.workspaceName,
        workspacePath: target.workspacePath,
        intent: 'general',
        turnScope: 'disabled',
        userPrompt: '',
        conversationId: null,
        disabledAgent: { id: activeAgentId, label: getAgentDisplayLabel(activeAgentId) },
        deliverables: [],
        historyDeliverables: [],
        historyGroups: [],
        others: [],
        otherCount: 0,
        icons: {},
        settings: panelSettings,
        integration,
        updatedAtMs: Date.now(),
        sessionSignature
      }
      return finish(disabledSnap)
    }
    const cachedConfirmed = confirmedByWorkspace.get(`${wsKey}|${sessionSignature}`)
    const hostWorking = await isWorkspaceAgentWorking(orca, target.workspaceId)

    // Keep confirmed previous-round snapshot frozen while the agent turn is actively running.
    if ((busyWorkspaces.has(wsKey) || hostWorking) && cachedConfirmed && !options.forceRefresh) {
      const frozen: DeliverablesSnapshot = {
        ...cachedConfirmed.snapshot,
        settings: panelSettings,
        integration,
        sessionSignature
      }
      return finish(frozen)
    }

    const agentSessionIds = await getPreferredSessionIds(orca, target.workspaceId)
    const preferredSessionIds: string[] = []
    if (activeSession?.providerSessionId) preferredSessionIds.push(activeSession.providerSessionId)
    for (const id of agentSessionIds) {
      if (!preferredSessionIds.includes(id)) preferredSessionIds.push(id)
    }
    const collected = collectDeliverableTurnGroups({
      workspacePath: target.workspacePath,
      scanAgySessions: settings.scanAgySessions,
      onlyCompletedTurns: true,
      extraExcludes: settings.extraExcludedGlobs,
      preferredSessionIds,
      requirePreferredSession: Boolean(activeSession?.providerSessionId),
      preferredProvider: activeSession?.provider || ''
    })

    if (collected.inProgress && cachedConfirmed && !options.forceRefresh) {
      const frozen: DeliverablesSnapshot = {
        ...cachedConfirmed.snapshot,
        settings: panelSettings,
        integration,
        sessionSignature
      }
      return finish(frozen)
    }

    // Pick the newest real transcript turn that yields at least one primary deliverable.
    let chosenGroup: (typeof collected.groups)[number] | null = null
    let chosenRanked: ReturnType<typeof classifyAndRankDeliverables> | null = null
    for (const group of collected.groups) {
      if (!group.candidates.length) continue
      const rankedGroup = classifyAndRankDeliverables(group.candidates, {
        userPrompt: group.userPrompt,
        extraExcludes: settings.extraExcludedGlobs,
        includeArchivedVersions: settings.includeArchivedVersions,
        maxCards: 50
      })
      if (rankedGroup.items.some((x) => x.tier === 'primary')) {
        chosenGroup = group
        chosenRanked = rankedGroup
        break
      }
    }

    const wsAll =
      collected.workspaceFiles ||
      scanWorkspaceFiles(target.workspacePath, { extraExcludes: settings.extraExcludedGlobs })
    const currentKeys = new Set((chosenRanked?.items || []).map((x) => normalizePathKey(x.absPath)))
    const historyCandidates = wsAll
      .filter((f) => !currentKeys.has(normalizePathKey(f.absPath)))
      .map((f) => ({ ...f, fromWorkspaceFallback: true }))
    const histRanked =
      historyCandidates.length > 0
        ? classifyAndRankDeliverables(historyCandidates, {
            userPrompt: '',
            extraExcludes: settings.extraExcludedGlobs,
            includeArchivedVersions: settings.includeArchivedVersions,
            maxCards: 50
          })
        : null

    const currentPrimaryRaw = chosenRanked
      ? chosenRanked.items.filter((x) => x.tier === 'primary').slice(0, settings.maxCards)
      : []
    const iconMap: Record<string, string> = {}
    const claimedHistoryKeys = new Set<string>()
    const historyGroups: HistoryTurnGroup[] = []
    let remainingHistoryBudget = settings.maxCards
    const chosenGroupIndex = chosenGroup ? collected.groups.indexOf(chosenGroup) : -1
    for (let gi = chosenGroupIndex + 1; gi < collected.groups.length && remainingHistoryBudget > 0; gi += 1) {
      const group = collected.groups[gi]
      if (!group.candidates.length) continue
      const rankedTurn = classifyAndRankDeliverables(group.candidates, {
        userPrompt: group.userPrompt,
        extraExcludes: settings.extraExcludedGlobs,
        includeArchivedVersions: settings.includeArchivedVersions,
        maxCards: 50
      })
      const turnItemsRaw = rankedTurn.items
        .filter((x) => {
          if (x.tier !== 'primary') return false
          const key = normalizePathKey(x.absPath)
          if (currentKeys.has(key) || claimedHistoryKeys.has(key)) return false
          return true
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs)
        .slice(0, remainingHistoryBudget)
      if (!turnItemsRaw.length) continue
      for (const item of turnItemsRaw) claimedHistoryKeys.add(normalizePathKey(item.absPath))
      remainingHistoryBudget -= turnItemsRaw.length
      const attached = attachIcons(turnItemsRaw, effectiveTheme, iconMap)
      const label = formatTurnLabel(group.userPrompt)
      const timestampMs =
        group.turnCompletedAtMs ||
        group.turnStartedAtMs ||
        Math.max(...turnItemsRaw.map((x) => x.mtimeMs || 0))
      historyGroups.push({
        key: `turn:${group.turnStartedAtMs || gi}:${label.slice(0, 24)}`,
        label,
        timestampMs,
        source: 'turn',
        items: attached
      })
    }
    const workspaceFallbackRaw = (histRanked?.items || [])
      .filter((x) => {
        if (x.tier !== 'primary') return false
        return !claimedHistoryKeys.has(normalizePathKey(x.absPath))
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, Math.max(0, remainingHistoryBudget))
    if (workspaceFallbackRaw.length > 0) {
      historyGroups.push({
        key: 'workspace:other',
        label: '',
        timestampMs: Math.max(...workspaceFallbackRaw.map((x) => x.mtimeMs || 0)),
        source: 'workspace',
        items: attachIcons(workspaceFallbackRaw, effectiveTheme, iconMap)
      })
    }
    const historyOtherRaw = chosenRanked
      ? (histRanked?.items || []).filter((x) => x.tier !== 'primary')
      : []
    const currentOthersRaw = chosenRanked
      ? chosenRanked.items.filter((x) => x.tier !== 'primary')
      : (histRanked?.items || []).filter((x) => x.tier !== 'primary')
    const allOtherRaw = [...currentOthersRaw, ...historyOtherRaw]

    const deliverables = attachIcons(currentPrimaryRaw, effectiveTheme, iconMap)
    const historyDeliverables = historyGroups.flatMap((g) => g.items)
    const others = !settings.filterProcessDeliverables
      ? attachIcons(allOtherRaw.slice(0, settings.maxCards), effectiveTheme, iconMap)
      : []
    const effectiveTurnScope = chosenGroup
      ? chosenGroup.turnScope
      : collected.groups.length > 0
        ? 'recent_session'
        : 'workspace_recent'

    const turnIdentityGroup = chosenGroup || collected.groups[0] || null
    const turnKey = turnIdentityGroup
      ? `${collected.conversationId || ''}|${turnIdentityGroup.turnStartedAtMs || `unknown:${turnIdentityGroup.turnId}`}|${turnIdentityGroup.userPrompt}`
      : ''
    const prevSnapshot = cachedConfirmed?.snapshot || readWorkspaceIndex(target.workspacePath)
    if (turnKey && prevSnapshot && prevSnapshot.turnKey === turnKey) {
      const present = new Set(deliverables.map((d) => normalizePathKey(d.absPath)))
      for (const prev of prevSnapshot.deliverables) {
        const key = normalizePathKey(prev.absPath)
        if (present.has(key)) continue
        let exists = false
        try {
          exists = fs.existsSync(prev.absPath)
        } catch {
          exists = false
        }
        if (exists) continue
        if (settings.extraExcludedGlobs.length && !classifyAndRankDeliverables([prev], { userPrompt: turnIdentityGroup?.userPrompt || '', extraExcludes: settings.extraExcludedGlobs }).items.length) continue
        deliverables.push(...attachIcons([{ ...prev, missing: true }], effectiveTheme, iconMap))
        present.add(key)
      }
    }

    const pinnedPaths = await readPinnedFilesForWorkspace(target.workspacePath)
    const pinnedKeySet = new Set(pinnedPaths.map((p) => normalizePathKey(p)))
    const byKey = new Map<string, DeliverableViewItem>()
    for (const item of [...deliverables, ...historyDeliverables, ...others]) {
      const k = normalizePathKey(item.absPath)
      if (pinnedKeySet.has(k)) item.pinned = true
      if (!byKey.has(k)) byKey.set(k, item)
    }
    const pinnedDeliverables: DeliverableViewItem[] = []
    for (const rawPin of pinnedPaths) {
      const k = normalizePathKey(rawPin)
      const existing = byKey.get(k)
      if (existing) {
        pinnedDeliverables.push({ ...existing, pinned: true })
        continue
      }
      try {
        if (fs.existsSync(rawPin)) {
          const st = fs.statSync(rawPin)
          if (st.isFile()) {
            const rel = target.workspacePath ? path.relative(target.workspacePath, rawPin) : path.basename(rawPin)
            const rankedPin = classifyAndRankDeliverables(
              [
                {
                  absPath: rawPin,
                  relPath: rel,
                  name: path.basename(rawPin),
                  ext: path.extname(rawPin).toLowerCase(),
                  sizeBytes: st.size,
                  mtimeMs: st.mtimeMs,
                  fromToolWrite: true
                }
              ],
              { userPrompt: '', extraExcludes: [] }
            )
            if (rankedPin.items[0]) {
              const attachedPin = attachIcons([rankedPin.items[0]], effectiveTheme, iconMap)[0]
              if (attachedPin) pinnedDeliverables.push({ ...attachedPin, pinned: true })
            }
          }
        }
      } catch {
        // ignore unreadable pinned file
      }
    }

    const botWs = isBotWorkspace(target.workspacePath)
    let newCount = 0
    if (botWs && target.workspacePath) {
      let lastSeenAtMs = await readBotLastSeen(target.workspacePath)
      if (lastSeenAtMs === 0) {
        // Establish initial baseline on first visit so pre-existing files are not all marked NEW.
        lastSeenAtMs = Date.now()
        await writeBotLastSeen(target.workspacePath, lastSeenAtMs)
      } else {
        const seenNewKeys = new Set<string>()
        for (const item of [...deliverables, ...historyDeliverables]) {
          if (!item.missing && item.mtimeMs > lastSeenAtMs) {
            item.isNew = true
            const k = normalizePathKey(item.absPath)
            if (!seenNewKeys.has(k)) {
              seenNewKeys.add(k)
              newCount += 1
            }
          }
        }
      }
    }

    const nextSignature = computeDeliverablesSignature(deliverables, historyDeliverables)
    const didChangeConfirmed =
      Boolean(options.notifyOnDiff) &&
      Boolean(cachedConfirmed) &&
      cachedConfirmed!.signature !== nextSignature

    const snapshot: DeliverablesSnapshot = {
      workspaceId: target.workspaceId,
      workspaceName: target.workspaceName,
      workspacePath: target.workspacePath,
      intent: chosenRanked?.intent ?? histRanked?.intent ?? 'general',
      turnScope:
        deliverables.length === 0 && historyDeliverables.length === 0 && allOtherRaw.length === 0 && pinnedDeliverables.length === 0
          ? 'empty'
          : effectiveTurnScope,
      userPrompt: chosenGroup?.userPrompt || collected.userPrompt,
      conversationId: collected.conversationId || null,
      isBotWorkspace: botWs,
      newCount,
      pinnedDeliverables,
      deliverables,
      historyDeliverables,
      historyGroups,
      others,
      otherCount: allOtherRaw.length,
      icons: iconMap,
      settings: panelSettings,
      integration,
      updatedAtMs: Date.now(),
      sessionSignature,
      ...(turnKey ? { turnKey } : {}),
      ...(didChangeConfirmed ? { refreshedNotice: true } : {})
    }

    return finish(snapshot, true)
  }

  async function updateStatusBar(snapshot: DeliverablesSnapshot): Promise<void> {
    if (!orca.host.has('statusBar.update')) return
    const curCount = snapshot.deliverables.length
    const totalCount = curCount + snapshot.historyDeliverables.length
    const st = STATUS_BAR_I18N[resolveWorkerLang(snapshot.settings.language)] || STATUS_BAR_I18N.en
    try {
      if (snapshot.disabledAgent) {
        await orca.host.call('statusBar.update', {
          id: STATUS_ITEM_ID,
          text: st.offLabel,
          tone: 'neutral',
          tooltip: st.offTip(snapshot.disabledAgent.label)
        })
        return
      }
      await orca.host.call('statusBar.update', {
        id: STATUS_ITEM_ID,
        text: totalCount > 0 ? `${st.label} ${totalCount}` : st.label,
        tone: curCount > 0 ? 'accent' : 'neutral',
        tooltip:
          totalCount > 0
            ? `${snapshot.workspaceName}: ${curCount} ${st.curWord} / ${snapshot.historyDeliverables.length} ${st.histWord}`
            : st.emptyTip
      })
    } catch {
      // ignore if host lacks statusBar.update
    }
  }

  async function openDeliverable(input: { absPath: string; relPath: string; mode?: OpenMode }): Promise<{
    ok: boolean
    openedWith: 'orca' | 'system' | 'reveal'
    message?: string
    errorCode?: OpenErrorCode
  }> {
    const requestedSurface: 'orca' | 'system' | 'reveal' =
      input?.mode === 'reveal' ? 'reveal' : input?.mode === 'system' ? 'system' : 'orca'
    if (typeof input?.absPath !== 'string' || !input.absPath.trim()) {
      return {
        ok: false,
        openedWith: requestedSurface,
        errorCode: 'file_missing',
        message: '无效的文件路径'
      }
    }
    const absPath = path.resolve(input.absPath)
    if (!fs.existsSync(absPath)) {
      return {
        ok: false,
        openedWith: requestedSurface,
        errorCode: 'file_missing',
        message: '文件不存在或已被移动'
      }
    }

    const effectiveMode: 'orca' | 'system' =
      input.mode === 'system' ? 'system' : 'orca'
    const target = await resolveWorkspaceTarget(orca)
    const insideWs = isInsideWorkspace(target.workspacePath, absPath)
    const sameSnapshotWorkspace =
      Boolean(latestSnapshot?.workspacePath) &&
      Boolean(target.workspacePath) &&
      normalizePathKey(latestSnapshot!.workspacePath!) === normalizePathKey(target.workspacePath!)
    const scannedPaths = new Set<string>()
    if (sameSnapshotWorkspace) {
      for (const item of [
        ...(latestSnapshot?.pinnedDeliverables || []),
        ...(latestSnapshot?.deliverables || []),
        ...(latestSnapshot?.historyDeliverables || []),
        ...(latestSnapshot?.others || [])
      ]) {
        scannedPaths.add(normalizePathKey(item.absPath))
      }
    }
    if (
      (input.mode === 'system' || input.mode === 'reveal') &&
      !insideWs &&
      !scannedPaths.has(normalizePathKey(absPath))
    ) {
      return {
        ok: false,
        openedWith: input.mode,
        errorCode: 'outside_workspace_denied',
        message: '仅允许打开当前工作区或已扫描交付物列表中的文件'
      }
    }

    if (input.mode === 'reveal') {
      const res = await revealInFileManager(absPath)
      return res.message
        ? { ok: res.ok, openedWith: 'reveal', message: res.message }
        : { ok: res.ok, openedWith: 'reveal' }
    }
    const relForOrca = target.workspacePath ? path.relative(target.workspacePath, absPath) : input.relPath

    if (effectiveMode === 'orca') {
      if (!target.workspaceId || !insideWs) {
        return {
          ok: false,
          openedWith: 'orca',
          errorCode: 'outside_workspace_orca',
          message: '该文件不在当前工作区内，请改用「默认应用打开」'
        }
      }
      try {
        await orca.host.call('editor.open', {
          workspaceId: target.workspaceId,
          path: relForOrca.replace(/\\/g, '/')
        })
        return { ok: true, openedWith: 'orca' }
      } catch (err) {
        return {
          ok: false,
          openedWith: 'orca',
          errorCode: 'open_orca_failed',
          message: err instanceof Error ? err.message : '在 Orca 中打开失败'
        }
      }
    }

    const sysRes = await openWithOsDefault(absPath)
    if (sysRes.message) {
      return {
        ok: sysRes.ok,
        openedWith: 'system',
        ...(sysRes.errorCode ? { errorCode: sysRes.errorCode } : {}),
        message: sysRes.message
      }
    }
    return { ok: sysRes.ok, openedWith: 'system' }
  }

  orca.panels.handle('deliverables.scan', async (input) =>
    scanWorkspace(input?.workspaceId, input?.theme || lastThemeMode, {
      forceRefresh: input?.forceRefresh === true,
      notifyOnDiff: input?.forceRefresh === true
    })
  )

  orca.panels.handle('deliverables.open', async (input) => openDeliverable(input))

  orca.panels.handle('deliverables.sessionSignature', async () => {
    let wsId = cachedPollWorkspaceId || latestSnapshot?.workspaceId || null
    if (!wsId) {
      const target = await resolveWorkspaceTarget(orca)
      wsId = target.workspaceId
      cachedPollWorkspaceId = wsId
    }
    const info = getActiveSessionInfo(wsId, { home: os.homedir() })
    ensureSessionWatcher(wsId, info?.key || '')
    return { signature: info?.key || '' }
  })

  orca.panels.handle('deliverables.copyPath', async (input) => {
    try {
      await copyTextToClipboard(input.absPath)
      return { ok: true }
    } catch {
      return { ok: false }
    }
  })

  orca.panels.handle('deliverables.updateSettings', async (input) => {
    await withInternalSettingsWrite(async () => {
      for (const [key, val] of Object.entries(input || {})) {
        if (val !== undefined) {
          await orca.settings.set(key, val as import('orca/worker').JsonValue)
        }
      }
    })
    if (
      typeof input?.language === 'string' ||
      typeof input?.themeMode === 'string' ||
      typeof input?.chatCardMaxItems === 'number' ||
      typeof input?.filterProcessDeliverables === 'boolean'
    ) {
      try {
        writeGlobalPrefs(
          {
            ...(typeof input?.language === 'string' ? { language: input.language } : {}),
            ...(input?.themeMode === 'auto' || input?.themeMode === 'light' || input?.themeMode === 'dark'
              ? { themeMode: input.themeMode }
              : {}),
            ...(typeof input?.chatCardMaxItems === 'number'
              ? { chatCardMaxItems: input.chatCardMaxItems }
              : {}),
            ...(typeof input?.filterProcessDeliverables === 'boolean'
              ? { filterProcessDeliverables: input.filterProcessDeliverables }
              : {})
          },
          os.homedir()
        )
      } catch {
        // ignore prefs write failure
      }
    }
    const snap = await scanWorkspace(undefined, lastThemeMode, { forceRefresh: true, notifyOnDiff: false })
    postSnapshot(snap)
    return { ok: true, settings: snap.settings }
  })

  orca.panels.handle('deliverables.ignoreFile', async (input) => {
    const rawSettings = await orca.settings.get().catch(() => ({}))
    const currentSettings = normalizeSettings(rawSettings as Record<string, unknown>)
    const absRaw = String(input?.absPath || '').trim()
    const relNormalized = String(input?.relPath || '')
      .replace(/\\/g, '/')
      .replace(/^\.\/+/, '')
      .trim()
    const rulePattern = absRaw
      ? `file:${path.resolve(absRaw).replace(/\\/g, '/')}`
      : relNormalized
    if (!rulePattern) {
      const snap =
        latestSnapshot ||
        (await scanWorkspace(undefined, lastThemeMode, { forceRefresh: false, notifyOnDiff: false }))
      return { ok: false, ignoredPattern: '', settings: snap.settings }
    }
    const existing = Array.isArray((rawSettings as Record<string, unknown>).ignoredFiles)
      ? ((rawSettings as Record<string, unknown>).ignoredFiles as string[]).filter((p) => typeof p === 'string') : []
    const alreadyIgnored =
      process.platform === 'win32'
        ? currentSettings.extraExcludedGlobs.some((p) => p.toLowerCase() === rulePattern.toLowerCase())
        : currentSettings.extraExcludedGlobs.includes(rulePattern)
    const nextList = alreadyIgnored ? existing : [...existing, rulePattern]
    await withInternalSettingsWrite(async () => {
      await orca.settings.set('ignoredFiles', nextList)
    })
    const snap = await scanWorkspace(undefined, lastThemeMode, { forceRefresh: true, notifyOnDiff: false })
    postSnapshot(snap)
    return { ok: true, ignoredPattern: rulePattern, settings: snap.settings }
  })

  orca.panels.handle('deliverables.unignoreFile', async (input) => {
    const rawSettings = await orca.settings.get().catch(() => ({}))
    const currentSettings = normalizeSettings(rawSettings as Record<string, unknown>)
    const targetLower = String(input?.pattern || '').trim().toLowerCase()
    if (!targetLower) {
      const snap =
        latestSnapshot ||
        (await scanWorkspace(undefined, lastThemeMode, { forceRefresh: false, notifyOnDiff: false }))
      return { ok: false, settings: snap.settings }
    }
    const raw = rawSettings as Record<string, unknown>
    const exact = Array.isArray(raw.ignoredFiles) ? raw.ignoredFiles.filter((p): p is string => typeof p === 'string') : []
    const nextExact = exact.filter((p) => p.toLowerCase() !== targetLower)
    const legacy = typeof raw.extraExcludedGlobs === 'string' ? raw.extraExcludedGlobs.split(',').map((p) => p.trim()).filter(Boolean) : []
    const nextLegacy = legacy.filter((p) => p.toLowerCase() !== targetLower)
    await withInternalSettingsWrite(async () => {
      if (nextExact.length !== exact.length) {
        await orca.settings.set('ignoredFiles', nextExact)
      }
      if (nextLegacy.length !== legacy.length) {
        await orca.settings.set('extraExcludedGlobs', nextLegacy.join(', '))
      }
    })
    const snap = await scanWorkspace(undefined, lastThemeMode, { forceRefresh: true, notifyOnDiff: false })
    postSnapshot(snap)
    return { ok: true, settings: snap.settings }
  })

  orca.panels.handle('deliverables.togglePin', async (input) => {
    const absRaw = String(input?.absPath || '').trim()
    const target = await resolveWorkspaceTarget(orca)
    if (!absRaw || !target.workspacePath) {
      return { ok: false, pinned: false, pinnedFiles: [] }
    }
    const resolved = path.resolve(absRaw)
    const targetKey = normalizePathKey(resolved)
    const existing = await readPinnedFilesForWorkspace(target.workspacePath)
    const hasAlready = existing.some((p) => normalizePathKey(p) === targetKey)
    const shouldPin = typeof input?.pinned === 'boolean' ? input.pinned : !hasAlready
    const next = shouldPin
      ? [resolved, ...existing.filter((p) => normalizePathKey(p) !== targetKey)]
      : existing.filter((p) => normalizePathKey(p) !== targetKey)
    await writePinnedFilesForWorkspace(target.workspacePath, next)
    const snap = await scanWorkspace(undefined, lastThemeMode, { forceRefresh: true, notifyOnDiff: false })
    postSnapshot(snap)
    return { ok: true, pinned: shouldPin, pinnedFiles: next }
  })

  orca.panels.handle('deliverables.markSeen', async (input) => {
    const target = await resolveWorkspaceTarget(orca, input?.workspaceId)
    const now = Date.now()
    if (!target.workspacePath) return { ok: false, lastSeenAtMs: now }
    await writeBotLastSeen(target.workspacePath, now)
    const snap = await scanWorkspace(input?.workspaceId, lastThemeMode, { forceRefresh: true, notifyOnDiff: false })
    postSnapshot(snap)
    return { ok: true, lastSeenAtMs: now }
  })

  orca.panels.handle('deliverables.toggleHook', (input) => withIntegrationUpdate(async () => {
    const rawSettings = await orca.settings.get().catch(() => ({}))
    const settings = normalizeSettings(rawSettings as Record<string, unknown>)
    const transaction = new FileTransaction()
    try {
      const enable = Boolean(input.enable)
      const available = await getOrcaInstalledAgentIds()
      if (enable && !available) throw new Error('Orca Agent availability unavailable')
      const selected = enable ? KNOWN_INTEGRATION_AGENTS.filter((id) => available?.includes(id)) : KNOWN_INTEGRATION_AGENTS
      setChatIntegrationEnabled({
        pluginRoot: getPluginRoot(),
        enable,
        homeDir: os.homedir(),
        transaction,
        availableAgentIds: available,
        agentIds: selected
      })
      const nextMap: Record<string, boolean> = { ...settings.agentEnabled }
      for (const id of selected) nextMap[id] = enable
      writeGlobalPrefs({ language: settings.language, themeMode: settings.themeMode, chatCardMaxItems: settings.chatCardMaxItems, disabledAgents: enable ? (readGlobalPrefs(os.homedir()).disabledAgents || []).filter((id) => !selected.includes(id)) : [...KNOWN_INTEGRATION_AGENTS] }, os.homedir(), transaction)
      transaction.commit()
      try { await withInternalSettingsWrite(() => orca.settings.set('agentEnabled', nextMap)) }
      catch (error) {
        try { transaction.rollback() } catch (rollbackError) { throw new Error(`${String(error)}; rollback incomplete: ${String(rollbackError)}`) }
        throw error
      }
      const snap = await scanWorkspace(undefined, lastThemeMode, { forceRefresh: true, notifyOnDiff: false })
      postSnapshot(snap)
      return { ok: true, integration: snap.integration }
    } catch (err) {
      return {
        ok: false,
        integration: await getHostIntegrationStatus(settings.agentEnabled),
        error: err instanceof Error ? err.message : String(err)
      }
    }
  }))

  orca.panels.handle('deliverables.toggleAgentIntegration', (input) => withIntegrationUpdate(async () => {
    const agentId = String(input?.agentId || '')
    const rawSettings = await orca.settings.get().catch(() => ({}))
    const settings = normalizeSettings(rawSettings as Record<string, unknown>)
    const transaction = new FileTransaction()
    if (!KNOWN_INTEGRATION_AGENTS.includes(agentId)) {
      return {
        ok: false,
        integration: await getHostIntegrationStatus(settings.agentEnabled),
        error: `未知 Agent: ${agentId}`
      }
    }
    try {
      const enable = Boolean(input.enable)
      const available = await getOrcaInstalledAgentIds()
      if (enable && (!available || !available.includes(agentId))) throw new Error(`Agent unavailable in Orca: ${agentId}`)
      setAgentIntegrationEnabled({
        pluginRoot: getPluginRoot(),
        agentId,
        enable,
        homeDir: os.homedir(),
        transaction,
        availableAgentIds: available
      })
      const nextMap: Record<string, boolean> = { ...settings.agentEnabled, [agentId]: enable }
      const prevDisabled = readGlobalPrefs(os.homedir()).disabledAgents || []
      const nextDisabled = enable
        ? prevDisabled.filter((id) => id !== agentId)
        : [...prevDisabled, agentId]
      writeGlobalPrefs({ language: settings.language, themeMode: settings.themeMode, chatCardMaxItems: settings.chatCardMaxItems, disabledAgents: nextDisabled }, os.homedir(), transaction)
      transaction.commit()
      try { await withInternalSettingsWrite(() => orca.settings.set('agentEnabled', nextMap)) }
      catch (error) {
        try { transaction.rollback() } catch (rollbackError) { throw new Error(`${String(error)}; rollback incomplete: ${String(rollbackError)}`) }
        throw error
      }
      const snap = await scanWorkspace(undefined, lastThemeMode, { forceRefresh: true, notifyOnDiff: false })
      postSnapshot(snap)
      return { ok: true, integration: snap.integration }
    } catch (err) {
      return {
        ok: false,
        integration: await getHostIntegrationStatus(settings.agentEnabled),
        error: err instanceof Error ? err.message : String(err)
      }
    }
  }))

  orca.events.on('workspace.changed', async () => {
    const snap = await scanWorkspace(undefined, lastThemeMode, { forceRefresh: false, notifyOnDiff: false })
    postSnapshot(snap)
  })

  orca.events.on('agent.status.changed', async (ev) => {
    const state = String(ev.state || '').toLowerCase()
    const eventIds = [ev.workspaceId, ev.workspaceListId].filter((id): id is string => Boolean(id))
    if (BUSY_AGENT_STATES.has(state)) {
      for (const id of eventIds) busyWorkspaces.add(id)
      return
    }
    if (COMPLETED_AGENT_STATES.has(state)) {
      for (const id of eventIds) busyWorkspaces.delete(id)
      const current = await resolveWorkspaceTarget(orca)
      if (eventIds.length > 0 && current.workspaceId && !eventIds.includes(current.workspaceId)) return
      const snap = await scanWorkspace(undefined, lastThemeMode, { forceRefresh: true, notifyOnDiff: true })
      postSnapshot(snap)
    }
  })

  orca.commands.register('deliverables.openPanel', async () => {
    await openSidebarPanel()
    const snap = await scanWorkspace(undefined, lastThemeMode, { forceRefresh: false, notifyOnDiff: false })
    postSnapshot(snap)
    return `Deliverables: ${snap.deliverables.length}`
  })

  orca.commands.register('deliverables.refresh', async () => {
    const snap = await scanWorkspace(undefined, lastThemeMode, { forceRefresh: true, notifyOnDiff: true })
    postSnapshot(snap)
    return `Refreshed ${snap.deliverables.length}`
  })

  orca.commands.register('deliverables.openTop', async () => {
    const snap = await scanWorkspace(undefined, lastThemeMode, { forceRefresh: false, notifyOnDiff: false })
    const top = snap.deliverables[0] || snap.historyDeliverables[0]
    if (!top) return 'No deliverables found'
    const mode = snap.settings.filenameClickMode === 'orca' ? 'orca' : 'system'
    const res = await openDeliverable({ absPath: top.absPath, relPath: top.relPath, mode })
    return res.ok ? `Opened ${top.name}` : (res.message || 'Failed to open')
  })

  orca.settings.onDidChange(async () => {
    if (internalSettingsWriteDepth > 0) return
    const snap = await scanWorkspace(undefined, lastThemeMode, { forceRefresh: true, notifyOnDiff: false })
    postSnapshot(snap)
  })
}
