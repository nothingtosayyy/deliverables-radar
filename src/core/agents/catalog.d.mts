export interface AgentCatalogEntry {
  id: string
  label: string
  level: 'L0' | 'L1' | 'L2'
  card: string
  kind: 'antigravity' | 'jsonl' | 'json' | 'sqlite'
  format?: string
  zst?: boolean
  searchRoots: string[]
  extraRoots?: Array<{ rel: string; kind?: string; format?: string; zst?: boolean }>
}
export const AGENT_CATALOG: AgentCatalogEntry[]
export const AGENT_IDS: string[]
