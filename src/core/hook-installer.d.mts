export function getGeminiConfigDir(homeDir?: string): string
export function getDeliverablesIndexDir(homeDir?: string): string
export function getGlobalPrefsPath(homeDir?: string): string
export function readGlobalPrefs(homeDir?: string): {
  tailCardOpenMode: 'last' | 'system' | 'orca'
  lastTailOpenMode: 'system' | 'orca'
}
export function writeGlobalPrefs(
  patch: Partial<{ tailCardOpenMode: 'last' | 'system' | 'orca'; lastTailOpenMode: 'system' | 'orca' }>,
  homeDir?: string
): {
  tailCardOpenMode: 'last' | 'system' | 'orca'
  lastTailOpenMode: 'system' | 'orca'
}
export function resolveTailEffectiveMode(prefs?: {
  tailCardOpenMode?: string
  lastTailOpenMode?: string
}): 'system' | 'orca'
export function getIntegrationStatus(homeDir?: string): {
  hooksPath: string
  rulePath: string
  hookInstalled: boolean
  ruleInstalled: boolean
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
}
