import type { ClassifiedDeliverable } from './classifier.mjs'

export function renderDeliverablesHtml(result: {
  deliverables: ClassifiedDeliverable[]
  suppressed: ClassifiedDeliverable[]
  intent: string
  summaryNotes?: Record<string, string>
}): string

export function resolveScratchDir(conversationId?: string | null): string | null

export function emitChatVisualCard(options: {
  deliverables: ClassifiedDeliverable[]
  suppressed: ClassifiedDeliverable[]
  intent: string
  conversationId?: string | null
  summaryNotes?: Record<string, string>
}): {
  visualTag: string | null
  filePath: string | null
  markdownFallback: string
}

export function formatUserMarkdownSummary(
  deliverables: ClassifiedDeliverable[],
  suppressed?: ClassifiedDeliverable[]
): string
