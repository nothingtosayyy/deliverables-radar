export type IntentKind = 'doc_report' | 'diagram_visual' | 'spreadsheet_data' | 'code_script' | 'general'
export type DeliverableTier = 'primary' | 'supporting' | 'archived' | 'process'

export interface CandidateFile {
  absPath: string
  relPath: string
  name: string
  ext: string
  sizeBytes: number
  mtimeMs: number
  missing?: boolean
  fromToolWrite?: boolean
  fromCommand?: boolean
  mentionedInResponse?: boolean
  fromWorkspaceFallback?: boolean
  responseSnippet?: string
}

export interface ClassifiedDeliverable {
  absPath: string
  relPath: string
  name: string
  ext: string
  formatLabel: string
  sizeBytes: number
  sizeLabel: string
  mtimeMs: number
  missing?: boolean
  tier: DeliverableTier
  roleKey: string
  roleLabel: string
  score: number
  summary: string
  supersededBy?: string
  reason: string
}

export interface ClassificationResult {
  intent: IntentKind
  items: ClassifiedDeliverable[]
  deliverables: ClassifiedDeliverable[]
  suppressed: ClassifiedDeliverable[]
}

export function formatBytes(bytes: number): string
export function detectIntent(promptText: string): IntentKind
export function isHardIgnoredPath(relPath: string, extraExcludes?: string[], absPath?: string): boolean
export function parseVersionToken(name: string): { stem: string; versionNum: number; isFinal: boolean } | null
export function classifyAndRankDeliverables(
  candidates: CandidateFile[],
  options?: {
    userPrompt?: string
    extraExcludes?: string[]
    includeArchivedVersions?: boolean
    maxCards?: number
  }
): ClassificationResult
