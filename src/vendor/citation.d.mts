import type { ReactNode } from 'react'

export interface CitationSource {
  title?: string
  url?: string
  src?: string
  icon?: ReactNode
}

export function Citation(props: {
  source: CitationSource
  number: number
  variant?: 'label' | 'number'
  onClick?: (e: { preventDefault?: () => void }) => void
  className?: string
  style?: Record<string, unknown>
  'data-testid'?: string
}): ReactNode
