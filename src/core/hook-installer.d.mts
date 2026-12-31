import type { FileTransaction } from './file-transaction.mjs'

export interface GlobalPrefs {
  tailCardOpenMode: 'last' | 'system' | 'orca'
  lastTailOpenMode: 'system' | 'orca'
  disabledAgents: string[]
  language: string
  themeMode: 'auto' | 'light' | 'dark'
  chatCardMaxItems: number
  extraExcludedGlobs: string[]
  filterProcessDeliverables: boolean
  includeArchivedVersions: boolean
}

export function getGeminiConfigDir(homeDir?: string): string
export function getDeliverablesIndexDir(homeDir?: string): string
export function getGlobalPrefsPath(homeDir?: string): string
export function readGlobalPrefs(homeDir?: string): GlobalPrefs
export function writeGlobalPrefs(
  patch: Partial<GlobalPrefs>,
  homeDir?: string,
  transaction?: FileTransaction
): GlobalPrefs
export function resolveTailEffectiveMode(prefs?: {
  tailCardOpenMode?: string
  lastTailOpenMode?: string
}): 'system' | 'orca'
export const KNOWN_INTEGRATION_AGENTS: string[]
export function getIntegrationStatus(
  homeDir?: string,
  availableAgentIds?: string[] | null
): {
  hooksPath: string
  rulePath: string
  hookInstalled: boolean
  ruleInstalled: boolean
  agyHookInstalled?: boolean
  agyMcpInstalled?: boolean
  qoderSettingsPath?: string
  qoderMcpPath?: string
  qoderHookInstalled?: boolean
  qoderMcpInstalled?: boolean
  installedAgents?: string[]
  presentAgents?: string[]
}
export function ensureAntigravityMcpSynced(
  pluginRoot: string,
  homeDir?: string
): { synced: boolean; reason?: string; mcpPath?: string }
export function setChatIntegrationEnabled(opts: {
  pluginRoot: string
  enable: boolean
  homeDir?: string
  transaction?: FileTransaction
  availableAgentIds?: string[] | null
  agentIds?: string[]
}): {
  hooksPath: string
  rulePath: string
  hookInstalled: boolean
  ruleInstalled: boolean
  installedAgents?: string[]
  presentAgents?: string[]
}
export function setAgentIntegrationEnabled(opts: {
  pluginRoot: string
  agentId: string
  enable: boolean
  homeDir?: string
  transaction?: FileTransaction
  availableAgentIds?: string[] | null
  agentIds?: string[]
}): {
  hooksPath: string
  rulePath: string
  hookInstalled: boolean
  ruleInstalled: boolean
  installedAgents?: string[]
  presentAgents?: string[]
}
