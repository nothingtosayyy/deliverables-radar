export function getGeminiConfigDir(homeDir?: string): string
export function getDeliverablesIndexDir(homeDir?: string): string
export function getGlobalPrefsPath(homeDir?: string): string
export function readGlobalPrefs(homeDir?: string): {
  tailCardOpenMode: 'last' | 'system' | 'orca'
  lastTailOpenMode: 'system' | 'orca'
  disabledAgents: string[]
}
export function writeGlobalPrefs(
  patch: Partial<{ tailCardOpenMode: 'last' | 'system' | 'orca'; lastTailOpenMode: 'system' | 'orca'; disabledAgents: string[] }>,
  homeDir?: string
): {
  tailCardOpenMode: 'last' | 'system' | 'orca'
  lastTailOpenMode: 'system' | 'orca'
  disabledAgents: string[]
}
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
  qoderSettingsPath?: string
  qoderMcpPath?: string
  qoderHookInstalled?: boolean
  qoderMcpInstalled?: boolean
  installedAgents?: string[]
  presentAgents?: string[]
}
export function setChatIntegrationEnabled(opts: {
  pluginRoot: string
  enable: boolean
  homeDir?: string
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
}): {
  hooksPath: string
  rulePath: string
  hookInstalled: boolean
  ruleInstalled: boolean
  installedAgents?: string[]
  presentAgents?: string[]
}
