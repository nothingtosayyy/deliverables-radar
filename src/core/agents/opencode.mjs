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
function getSqliteTables(db) {
  const rows = db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')").all()
  return new Set(rows.map((r) => String(r?.name || '')))
}

/**
 * Discover OpenCode / ZCode SQLite sessions without copying or locking the DB.
 * Supports both OpenCode v1 (`session`/`message`/`part`) and v2 (`session_v2`/`session_message`/`session_part`).
 * @param {{ home?: string, maxSessions?: number }} [options]
 * @returns {Array<{ transcriptPath: string, conversationId: string, mtimeMs: number, agentId: string, format: 'opencode-sqlite', workspacePath: string }>}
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
      db = new sqlite.DatabaseSync(dbInfo.file, { readOnly: true, timeout: 1000 })
      const tables = getSqliteTables(db)
      const seenIds = new Set()
      if (tables.has('session_v2')) {
        const rowsV2 = db
          .prepare('SELECT id, directory, time_updated FROM session_v2 ORDER BY time_updated DESC LIMIT ?')
          .all(maxSessions)
        const v2AgentId = dbInfo.agentId === 'opencode' ? 'opencode2' : dbInfo.agentId
        for (const row of rowsV2) {
          if (!row || !row.id) continue
          const id = String(row.id)
          seenIds.add(id)
          out.push({
            transcriptPath: `${SCHEME}${encodeURIComponent(dbInfo.file)}#${encodeURIComponent(id)}`,
            conversationId: id,
            mtimeMs: Number(row.time_updated) || dbInfo.mtimeMs,
            agentId: v2AgentId,
            format: 'opencode-sqlite',
            workspacePath: row.directory || ''
          })
        }
      }
      if (tables.has('session')) {
        const rows = db
          .prepare('SELECT id, directory, time_updated FROM session ORDER BY time_updated DESC LIMIT ?')
          .all(maxSessions)
        for (const row of rows) {
          if (!row || !row.id) continue
          const id = String(row.id)
          if (seenIds.has(id)) continue
          seenIds.add(id)
          out.push({
            transcriptPath: `${SCHEME}${encodeURIComponent(dbInfo.file)}#${encodeURIComponent(id)}`,
            conversationId: id,
            mtimeMs: Number(row.time_updated) || dbInfo.mtimeMs,
            agentId: dbInfo.agentId,
            format: 'opencode-sqlite',
            workspacePath: row.directory || ''
          })
        }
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
  const tool = String(part?.tool || part?.name || '').toLowerCase()
  const input = part?.state?.input || part?.input || {}
  const calls = []
  if (tool.includes('patch')) {
    const patchText = input.patchText || input.patch || input.input || ''
    for (const p of extractPatchPaths(String(patchText))) {
      calls.push({ name: 'write_file', args: { file_path: p } })
    }
  } else if (tool === 'write' || tool === 'edit' || tool === 'multiedit' || tool === 'write_file' || tool === 'edit_file') {
    const p = input.filePath || input.file_path || input.path || ''
    if (typeof p === 'string' && p.trim()) calls.push({ name: 'write_file', args: { file_path: p } })
  } else if (tool === 'bash' || tool === 'shell') {
    calls.push({ name: 'command', args: { command: String(input.command || '') } })
  } else if (tool) {
    calls.push({ name: tool, args: input })
  }
  return calls
}

function parseJsonSafe(raw) {
  try {
    return JSON.parse(raw || '{}')
  } catch {
    return {}
  }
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
  const sqlite = loadSqlite()
  if (!sqlite) return { ok: false }
  let dbPath = ''
  let sessionId = ''
  try {
    dbPath = decodeURIComponent(rest.slice(0, hashIdx))
    sessionId = decodeURIComponent(rest.slice(hashIdx + 1))
  } catch {
    return { ok: false }
  }
  let db = null
  try {
    db = new sqlite.DatabaseSync(dbPath, { readOnly: true, timeout: 1000 })
    const tables = getSqliteTables(db)
    let messages = []
    let partStmt = null
    let isV2 = false
    if (tables.has('session_message') && tables.has('session_part')) {
      messages = db
        .prepare('SELECT id, type, seq, time_created, time_updated, data FROM session_message WHERE session_id = ? ORDER BY seq ASC, time_created ASC')
        .all(sessionId)
      if (messages.length > 0 || !tables.has('message')) {
        partStmt = db.prepare('SELECT type, time_created, data FROM session_part WHERE message_id = ? ORDER BY ordinal ASC, time_created ASC')
        isV2 = true
      }
    }
    if (!isV2 && tables.has('message') && tables.has('part')) {
      messages = db
        .prepare('SELECT id, time_created, data FROM message WHERE session_id = ? ORDER BY time_created ASC')
        .all(sessionId)
      partStmt = db.prepare('SELECT time_created, data FROM part WHERE message_id = ? ORDER BY time_created ASC')
    }
    if (!partStmt) return { ok: false }
    const steps = []
    let skipSynthetic = false
    for (const msg of messages) {
      const meta = parseJsonSafe(msg.data)
      const role = isV2 ? String(msg.type || meta.role || '').toLowerCase() : String(meta.role || '').toLowerCase()
      const parts = partStmt.all(msg.id).map((p) => {
        const parsed = parseJsonSafe(p.data)
        if (p?.type && !parsed.type) parsed.type = p.type
        return parsed
      })
      const partText = parts
        .filter((p) => p.type === 'text' && typeof p.text === 'string')
        .map((p) => p.text)
        .join('\n')
      const texts = partText || (typeof meta.text === 'string' ? meta.text : '')
      const createdIso = toIso(meta.time?.created ?? msg.time_created)
      const completedIso = toIso(meta.time?.completed ?? meta.time?.created ?? msg.time_updated ?? msg.time_created)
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
      let emittedTool = false
      for (const part of parts) {
        if (part?.type !== 'tool') continue
        for (const call of toolPartToCalls(part)) {
          emittedTool = true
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
      const done = finish !== 'tool-calls' && finish !== 'tool_use'
      if (texts.trim()) {
        steps.push({
          type: 'PLANNER_RESPONSE',
          content: texts,
          tool_calls: [],
          status: done ? 'DONE' : 'RUNNING',
          created_at: completedIso
        })
      } else if (done && emittedTool) {
        steps.push({
          type: 'PLANNER_RESPONSE',
          content: '',
          tool_calls: [],
          status: 'DONE',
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
