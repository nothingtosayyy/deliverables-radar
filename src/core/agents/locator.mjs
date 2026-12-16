import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AGENT_CATALOG } from './catalog.mjs'

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'logs',
  'log',
  'cache',
  'skills',
  'bin',
  'ide',
  'extensions',
  'memory',
  'context-mode',
  'antigravity',
  'antigravity-cli',
  'config',
  'sandbox'
])

const MAX_DEPTH = 4
const MAX_FILES_PER_ROOT = 600

function walkFiles(root, kind, zst, visit) {
  let visited = 0
  const queue = [{ dir: root, depth: 0 }]
  while (queue.length > 0 && visited < MAX_FILES_PER_ROOT) {
    const cur = queue.shift()
    if (!cur) break
    let entries = []
    try {
      entries = fs.readdirSync(cur.dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const full = path.join(cur.dir, entry.name)
      if (entry.isDirectory()) {
        if (cur.depth < MAX_DEPTH && !SKIP_DIRS.has(entry.name)) {
          queue.push({ dir: full, depth: cur.depth + 1 })
        }
        continue
      }
      if (!entry.isFile()) continue
      const lower = entry.name.toLowerCase()
      const isJsonl =
        lower.endsWith('.jsonl') ||
        (zst && (lower.endsWith('.jsonl.zst') || lower.endsWith('.jsonl.zstd')))
      const isJson = kind === 'json' && lower.endsWith('.json')
      if (!isJsonl && !isJson) continue
      try {
        const st = fs.statSync(full)
        if (st.isFile()) {
          visited += 1
          visit(full, st)
        }
      } catch {
        // skip unreadable
      }
    }
  }
}

/**
 * Discover session transcript candidates for every agent in the Orca catalog.
 * Read-only; callers bound the number of files they actually parse.
 *
 * @param {{ home?: string, extraRoots?: Array<{ root: string, agentId: string, format?: string }> }} [options]
 * @returns {Array<{ transcriptPath: string, conversationId: string, mtimeMs: number, agentId: string, format: string }>}
 */
export function discoverAgentTranscripts(options = {}) {
  const home = options.home || os.homedir()
  const seen = new Set()
  const out = []

  const add = (agentId, format, file, st) => {
    const key = process.platform === 'win32' ? path.resolve(file).toLowerCase() : path.resolve(file)
    if (seen.has(key)) return
    seen.add(key)
    out.push({
      transcriptPath: file,
      conversationId: path.basename(file).replace(/\.(jsonl(\.zst)?|json)$/i, ''),
      mtimeMs: st.mtimeMs,
      agentId,
      format: format || 'auto'
    })
  }

  for (const def of AGENT_CATALOG) {
    if (def.kind === 'antigravity' || def.kind === 'sqlite') continue
    const kind = def.kind === 'json' ? 'json' : 'jsonl'
    for (const rel of def.searchRoots || []) {
      const root = path.isAbsolute(rel) ? rel : path.join(home, rel)
      if (!fs.existsSync(root)) continue
      walkFiles(root, kind, Boolean(def.zst), (file, st) => add(def.id, def.format, file, st))
    }
    for (const extra of def.extraRoots || []) {
      const root = path.isAbsolute(extra.rel) ? extra.rel : path.join(home, extra.rel)
      if (!fs.existsSync(root)) continue
      walkFiles(root, extra.kind === 'json' ? 'json' : 'jsonl', Boolean(extra.zst), (file, st) =>
        add(def.id, extra.format || def.format, file, st)
      )
    }
  }

  for (const extra of options.extraRoots || []) {
    if (!extra?.root || !fs.existsSync(extra.root)) continue
    walkFiles(extra.root, 'jsonl', false, (file, st) => add(extra.agentId || 'custom', extra.format, file, st))
  }

  return out
}
