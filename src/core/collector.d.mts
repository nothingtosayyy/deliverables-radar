import type { CandidateFile } from './classifier.mjs'

export function isBotWorkspace(workspacePath: string | null | undefined): boolean
export function getDefaultSessionRoots(): string[]
export function getTranscriptCacheStats(): { rawHits: number; rawMisses: number; parsedHits: number; parsedMisses: number; rawSize: number; parsedSize: number }
export function clearTranscriptParseCache(): void
export function normalizePathKey(p: string): string
export function extractCleanUserPrompt(raw: string): string
export function extractFileTokensFromText(text: string): string[]
export function cleanResponseSnippet(rawLine: string, fileName?: string): string
export function extractSnippetForFile(responseText: string, fileName: string): string
export function isTurnCompleted(turnSteps: unknown[]): boolean
export function findMatchingTranscript(
  workspacePath: string,
  options?: { sessionRoots?: string[]; qoderRoots?: string[]; maxCandidates?: number; home?: string; transcriptPath?: string; preferredSessionIds?: string[]; requirePreferredSession?: boolean; preferredProvider?: string }
): { transcriptPath: string; conversationId: string; mtimeMs: number; agentId?: string; format?: string } | null
export type DeliverableTurnSummary = {
  turnId: string
  userPrompt: string
  turnStartedAtMs: number
  turnCompletedAtMs: number
  finalResponseText: string
  toolWriteTokens: string[]
  commandTokens: string[]
  mentionedTokens: string[]
  turnScope: 'current' | 'recent_session'
}
export function parseDeliverableTurns(
  transcriptPath: string,
  options?: { onlyCompletedTurns?: boolean; maxTurns?: number }
): { inProgress: boolean; turns: DeliverableTurnSummary[] } | null
export function parseLatestDeliverableTurn(
  transcriptPath: string,
  options?: { onlyCompletedTurns?: boolean; currentTurnOnly?: boolean }
): {
  userPrompt: string
  turnStartedAtMs: number
  turnCompletedAtMs: number
  finalResponseText: string
  toolWriteTokens: string[]
  commandTokens: string[]
  mentionedTokens: string[]
  turnScope: 'current' | 'recent_session'
  inProgress: boolean
} | null
export function scanWorkspaceFiles(
  workspacePath: string,
  options?: { maxDepth?: number; maxFiles?: number; extraExcludes?: string[] }
): Array<{
  absPath: string
  relPath: string
  name: string
  ext: string
  sizeBytes: number
  mtimeMs: number
}>
export function collectCandidateFiles(params: {
  workspacePath: string
  userPrompt?: string
  explicitFiles?: string[]
  toolFiles?: Array<{ absPath: string; mtimeMs?: number }>
  sessionRoots?: string[]
  scanAgySessions?: boolean
  onlyCompletedTurns?: boolean
  currentTurnOnly?: boolean
  includeWorkspaceRecent?: boolean
  allowWorkspaceFallback?: boolean
  extraExcludes?: string[]
  recentWindowHours?: number
  home?: string
  transcriptPath?: string
  preferredSessionIds?: string[]
  requirePreferredSession?: boolean
  preferredProvider?: string
}): {
  userPrompt: string
  finalResponseText: string
  conversationId: string | null
  turnScope: 'current' | 'recent_session' | 'workspace_recent'
  inProgress: boolean
  candidates: CandidateFile[]
}
export function collectDeliverableTurnGroups(params: {
  workspacePath: string
  sessionRoots?: string[]
  qoderRoots?: string[]
  scanAgySessions?: boolean
  onlyCompletedTurns?: boolean
  extraExcludes?: string[]
  maxTurns?: number
  home?: string
  transcriptPath?: string
  preferredSessionIds?: string[]
  requirePreferredSession?: boolean
  preferredProvider?: string
}): {
  conversationId: string | null
  inProgress: boolean
  userPrompt: string
  finalResponseText: string
  groups: Array<DeliverableTurnSummary & { candidates: CandidateFile[] }>
  workspaceFiles: Array<{
    absPath: string
    relPath: string
    name: string
    ext: string
    sizeBytes: number
    mtimeMs: number
  }>
}
