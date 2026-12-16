export function discoverAgentTranscripts(options?: { home?: string }): Array<{
  transcriptPath: string
  conversationId: string
  mtimeMs: number
  agentId: string
  format: string
}>
