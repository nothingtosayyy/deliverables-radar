import type { ClassifiedDeliverable, IntentKind } from '../core/classifier.mjs'

export type OpenMode = 'auto' | 'orca' | 'system' | 'reveal'
export type OpenErrorCode =
  | 'file_missing'
  | 'outside_workspace_denied'
  | 'outside_workspace_orca'
  | 'no_default_app'
  | 'open_orca_failed'
  | 'open_system_failed'
export type FilenameClickMode = 'system' | 'orca'
export type CardSize = 'compact' | 'medium' | 'large'
export type PluginThemeMode = 'auto' | 'light' | 'dark'
export type PluginLanguage =
  | 'auto'
  | 'zh-CN'
  | 'zh-TW'
  | 'en'
  | 'ja'
  | 'ko'
  | 'fr'
  | 'de'
  | 'es'

export type DeliverableCategory = 'all' | 'doc' | 'sheet' | 'visual' | 'code'

export interface DeliverableViewItem extends ClassifiedDeliverable {
  iconKey: string
  pinned?: boolean
  isNew?: boolean
}

export interface IntegrationStatus {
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
  enabledAgents?: string[]
}

export interface DisabledAgentInfo {
  id: string
  label: string
}

export interface PanelSettingsState {
  filterProcessDeliverables: boolean
  language: PluginLanguage
  themeMode?: PluginThemeMode
  cardSize?: CardSize
  chatCardMaxItems?: number
  extraExcludedGlobs?: string[]
  filenameClickMode: FilenameClickMode
}

export interface HistoryTurnGroup {
  key: string
  label: string
  timestampMs: number
  source: 'turn' | 'workspace'
  items: DeliverableViewItem[]
}

export interface DeliverablesSnapshot {
  workspaceId: string | null
  workspaceName: string
  workspacePath: string | null
  intent: IntentKind
  turnScope: 'current' | 'recent_session' | 'workspace_recent' | 'empty' | 'disabled'
  userPrompt: string
  conversationId: string | null
  disabledAgent?: DisabledAgentInfo | null
  isBotWorkspace?: boolean
  newCount?: number
  pinnedDeliverables?: DeliverableViewItem[]
  deliverables: DeliverableViewItem[]
  historyDeliverables: DeliverableViewItem[]
  historyGroups?: HistoryTurnGroup[]
  others: DeliverableViewItem[]
  otherCount: number
  icons: Record<string, string>
  settings: PanelSettingsState
  integration: IntegrationStatus
  updatedAtMs: number
  refreshedNotice?: boolean
  turnKey?: string
  sessionSignature?: string
  generation?: number
  workerId?: string
  stale?: boolean
}

declare module 'orca' {
  interface PluginRequests {
    'deliverables.scan': {
      input: { workspaceId?: string; theme?: 'light' | 'dark'; forceRefresh?: boolean } | undefined
      output: DeliverablesSnapshot
    }
    'deliverables.open': {
      input: { absPath: string; relPath: string; mode?: OpenMode }
      output: {
        ok: boolean
        openedWith: 'orca' | 'system' | 'reveal'
        message?: string
        errorCode?: OpenErrorCode
      }
    }
    'deliverables.copyPath': {
      input: { absPath: string }
      output: { ok: boolean }
    }
    'deliverables.updateSettings': {
      input: Partial<PanelSettingsState>
      output: { ok: boolean; settings: PanelSettingsState }
    }
    'deliverables.ignoreFile': {
      input: { relPath: string; absPath?: string }
      output: { ok: boolean; ignoredPattern: string; settings: PanelSettingsState }
    }
    'deliverables.unignoreFile': {
      input: { pattern: string }
      output: { ok: boolean; settings: PanelSettingsState }
    }
    'deliverables.toggleHook': {
      input: { enable: boolean }
      output: { ok: boolean; integration: IntegrationStatus; error?: string }
    }
    'deliverables.toggleAgentIntegration': {
      input: { agentId: string; enable: boolean }
      output: { ok: boolean; integration: IntegrationStatus; error?: string }
    }
    'deliverables.sessionSignature': {
      input: Record<string, never> | undefined
      output: { signature: string }
    }
    'deliverables.togglePin': {
      input: { absPath: string; pinned?: boolean }
      output: { ok: boolean; pinned: boolean; pinnedFiles: string[] }
    }
    'deliverables.markSeen': {
      input: { workspaceId?: string } | undefined
      output: { ok: boolean; lastSeenAtMs: number }
    }
  }

  interface PluginPanelEvents {
    'deliverables.updated': DeliverablesSnapshot
    'deliverables.sessionSwitch': { signature: string }
  }
}
