export function getActiveSessionInfo(
  workspaceId: string | null | undefined,
  options?: { home?: string; baseDir?: string; profileDb?: string; domainDb?: string }
): {
  tabId: string
  key: string
  provider: string | null
  providerSessionId: string | null
} | null
