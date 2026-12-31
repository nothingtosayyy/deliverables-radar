import type { DeliverableCategory, DeliverableViewItem } from '../shared/protocol'
import type { LangStrings } from './i18n'

export function getOrcaThemeMode(): 'light' | 'dark' {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

export function formatRelative(ms: number, t: LangStrings): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000))
  if (diffSec < 60) return t.justNow
  const mins = Math.floor(diffSec / 60)
  if (mins < 60) return t.minsAgo(mins)
  const hours = Math.floor(mins / 60)
  if (hours < 24) return t.hoursAgo(hours)
  return t.daysAgo(Math.floor(hours / 24))
}

export function matchesCategory(item: DeliverableViewItem, category: DeliverableCategory): boolean {
  if (category === 'all') return true
  const role = item.roleKey || ''
  const ext = (item.ext || '').toLowerCase()
  if (category === 'doc') {
    return role === 'doc' || role === 'note' || ['.docx', '.doc', '.pdf', '.pptx', '.ppt', '.md', '.txt', '.rtf'].includes(ext)
  }
  if (category === 'sheet') {
    return role === 'sheet' || role === 'data' || ['.xlsx', '.xlsm', '.xls', '.csv', '.tsv', '.json'].includes(ext)
  }
  if (category === 'visual') {
    return (
      role === 'visual' ||
      role === 'image' ||
      ['.html', '.htm', '.svg', '.drawio', '.excalidraw', '.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)
    )
  }
  if (category === 'code') {
    return (
      role === 'code' ||
      ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs', '.java', '.sh', '.ps1', '.css', '.sql', '.yaml', '.yml', '.toml'].includes(ext)
    )
  }
  return true
}

export function filterItems(
  items: DeliverableViewItem[],
  query: string,
  category: DeliverableCategory = 'all'
): DeliverableViewItem[] {
  const q = query.trim().toLowerCase()
  return items.filter((item) => {
    if (!matchesCategory(item, category)) return false
    if (!q) return true
    return (
      item.name.toLowerCase().includes(q) ||
      item.relPath.toLowerCase().includes(q) ||
      item.summary.toLowerCase().includes(q)
    )
  })
}

export function matchClipboardItem(items: DeliverableViewItem[], clip: string): DeliverableViewItem | undefined {
  const normClip = clip.replace(/\\/g, '/').toLowerCase()
  return items.find((item) => {
    const abs = item.absPath.replace(/\\/g, '/').toLowerCase()
    const rel = item.relPath.replace(/\\/g, '/').toLowerCase()
    const name = item.name.toLowerCase()
    return abs === normClip || rel === normClip || name === normClip || normClip.endsWith(`/${name}`)
  })
}

export async function readClipboardText(): Promise<string> {
  try {
    if (navigator.clipboard?.readText) {
      return (await navigator.clipboard.readText()).trim()
    }
  } catch {
    // ignore clipboard permission errors
  }
  return ''
}
