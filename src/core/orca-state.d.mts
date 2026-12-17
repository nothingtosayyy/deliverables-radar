export function watchActiveSession(workspaceId: string | null | undefined, onChange: () => void, options?: { home?: string; baseDir?: string }): () => void
export function getActiveSessionInfo(
  workspaceId: string | null | undefined,
  options?: { home?: string; baseDir?: string; profileDb?: string; domainDb?: string; bypassCache?: boolean }
): {
  tabId: string
  key: string
  provider: string | null
  providerSessionId: string | null
  launchAgent?: string | null
  ptyId?: string | null
} | null
