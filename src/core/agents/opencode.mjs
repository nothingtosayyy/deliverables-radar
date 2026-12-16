import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const SCHEME = 'opencode-sqlite://'

function loadSqlite() {
  try {
    return require('node:sqlite')
  } catch {
    return null
  }
}

function listOpencodeDbs(home) {
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
  const entries = []
  const addDir = (dir, agentId) => {
    if (!dir || !fs.existsSync(dir)) return
    let names = []
    try {
      names = fs.readdirSync(dir)
    } catch {
      return
    }
    for (const name of names) {
      if (!name.endsWith('.db') && !name.endsWith('.sqlite')) continue
      const full = path.join(dir, name)
      try {
        const st = fs.statSync(full)
        if (st.isFile()) entries.push({ file: full, mtimeMs: st.mtimeMs, agentId })
      } catch {
        // skip
      }
    }
  }
  addDir(path.join(home, '.local', 'share', 'opencode'), 'opencode')
  addDir(path.join(localAppData, 'opencode'), 'opencode')
  addDir(path.join(home, '.local', 'share', 'opencode2'), 'opencode2')
  addDir(path.join(localAppData, 'opencode2'), 'opencode2')
  addDir(path.join(home, '.zcode', 'cli', 'db'), 'zcode')
  return entries.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 6)
}

/**
 * Discover recent OpenCode SQLite sessions (read-only).
 * @param {{ home?: string, maxSessions?: number }} [options]
 */
export function discoverOpencodeCandidates(options = {}) {
  const sqlite = loadSqlite()
  if (!sqlite) return []
  const home = options.home || os.homedir()
  const maxSessions = options.maxSessions ?? 40
  const out = []
  for (const dbInfo of listOpencodeDbs(home)) {
    let db = null
    try {
      db = new sqlite.DatabaseSync(dbInfo.file, { readOnly: true })
      const rows = db
        .prepare('SELECT id, directory, time_updated FROM session ORDER BY time_updated DESC LIMIT ?')
        .all(maxSessions)
      for (const row of rows) {
        if (!row || !row.id) continue
        out.push({
          transcriptPath: `${SCHEME}${encodeURIComponent(dbInfo.file)}#${encodeURIComponent(row.id)}`,
          conversationId: row.id,
          mtimeMs: Number(row.time_updated) || dbInfo.mtimeMs,
          agentId: dbInfo.agentId,
          format: 'opencode-sqlite',
          workspacePath: row.directory || ''
        })
      }
    } catch {
      // ignore unreadable/foreign db
    } finally {
      try {
        db?.close?.()
      } catch {
        // ignore
      }
    }
  }
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs)
}

function extractPatchPaths(text) {
  const out = []
  const re = /^\*\*\* (?:Add|Update|Delete) File:\s*(.+)$/gm
  let m
  while ((m = re.exec(text))) {
    if (m[1] && m[1].trim()) out.push(m[1].trim())
  }
  return out
}

function toIso(ms) {
  const n = Number(ms)
  if (!Number.isFinite(n)) return undefined
  return new Date(n).toISOString()
}

function toolPartToCalls(part) {
  const tool = String(part?.tool || '').toLowerCase()
  const input = part?.state?.input || {}
  const calls = []
  if (tool.includes('patch')) {
    const patchText = input.patchText || input.patch || input.input || ''
    for (const p of extractPatchPaths(String(patchText))) {
      calls.push({ name: 'write_file', args: { file_path: p } })
    }
  } else if (tool === 'write' || tool === 'edit' || tool === 'multiedit') {
    const p = input.filePath || input.file_path || input.path || ''
    if (typeof p === 'string' && p.trim()) calls.push({ name: 'write_file', args: { file_path: p } })
  } else if (tool === 'bash' || tool === 'shell') {
    calls.push({ name: 'command', args: { command: String(input.command || '') } })
  } else if (tool) {
    calls.push({ name: tool, args: input })
  }
  return calls
}

/**
 * Parse an OpenCode SQLite session URI into normalized step records.
 * @param {string} transcriptPath
 * @returns {{ ok: boolean, steps?: any[], conversationId?: string }}
 */
export function parseOpencodeTranscript(transcriptPath) {
  if (!transcriptPath || !transcriptPath.startsWith(SCHEME)) return { ok: false }
  const rest = transcriptPath.slice(SCHEME.length)
  const hashIdx = rest.lastIndexOf('#')
  if (hashIdx <= 0) return { ok: false }
  const dbPath = decodeURIComponent(rest.slice(0, hashIdx))
  const sessionId = decodeURIComponent(rest.slice(hashIdx + 1))
  const sqlite = loadSqlite()
  if (!sqlite) return { ok: false }
  let db = null
  try {
    db = new sqlite.DatabaseSync(dbPath, { readOnly: true })
    const messages = db.prepare('SELECT id, time_created, data FROM message WHERE session_id = ? ORDER BY time_created ASC').all(sessionId)
    const partStmt = db.prepare('SELECT time_created, data FROM part WHERE message_id = ? ORDER BY time_created ASC')
    const steps = []
    let skipSynthetic = false
    for (const msg of messages) {
      let meta = {}
      try {
        meta = JSON.parse(msg.data || '{}')
      } catch {
        meta = {}
      }
      const role = String(meta.role || '').toLowerCase()
      const parts = partStmt.all(msg.id).map((p) => {
        try {
          return JSON.parse(p.data || '{}')
        } catch {
          return {}
        }
      })
      const texts = parts
        .filter((p) => p.type === 'text' && typeof p.text === 'string')
        .map((p) => p.text)
        .join('\n')
      const createdIso = toIso(meta.time?.created ?? msg.time_created)
      const completedIso = toIso(meta.time?.completed ?? meta.time?.created ?? msg.time_created)
      if (role === 'user') {
        const t = texts.trim()
        if (!t) continue
        if (t.startsWith('[Deliverables Radar]')) {
          skipSynthetic = true
          continue
        }
        skipSynthetic = false
        steps.push({ type: 'USER_INPUT', content: t, created_at: createdIso })
        continue
      }
      if (role !== 'assistant') continue
      if (skipSynthetic) continue
      for (const part of parts) {
        if (part?.type !== 'tool') continue
        for (const call of toolPartToCalls(part)) {
          steps.push({
            type: 'PLANNER_RESPONSE',
            content: '',
            tool_calls: [call],
            status: 'RUNNING',
            created_at: createdIso
          })
        }
      }
      const finish = String(meta.finish || '').toLowerCase()
      if (texts.trim()) {
        const done = finish !== 'tool-calls' && finish !== 'tool_use'
        steps.push({
          type: 'PLANNER_RESPONSE',
          content: texts,
          tool_calls: [],
          status: done ? 'DONE' : 'RUNNING',
          created_at: completedIso
        })
      }
    }
    return { ok: true, steps, conversationId: sessionId }
  } catch {
    return { ok: false }
  } finally {
    try {
      db?.close?.()
    } catch {
      // ignore
    }
  }
}
