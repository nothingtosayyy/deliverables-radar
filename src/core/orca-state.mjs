import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const infoCache = new Map()
const profileDbCache = new Map()

function fileStamps(files) {
  return files
    .map((file) => {
      try {
        const st = fs.statSync(file)
        return `${file}:${st.mtimeMs}:${st.size}`
      } catch {
        return `${file}:0`
      }
    })
    .join('|')
}

function findProfileStateDbCached(base) {
  const cached = profileDbCache.get(base)
  if (cached && fs.existsSync(cached)) return cached
  if (cached) profileDbCache.delete(base)
  const found = findProfileStateDb(base)
  if (found) profileDbCache.set(base, found)
  return found
}

function loadSqlite() {
  try {
    return require('node:sqlite')
  } catch {
    return null
  }
}

function getOrcaBaseDirs(home) {
  const dirs = []
  if (process.env.ORCA_USER_DATA_PATH) dirs.push(process.env.ORCA_USER_DATA_PATH)
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
    dirs.push(path.join(appData, 'orca'))
  } else if (process.platform === 'darwin') {
    dirs.push(path.join(home, 'Library', 'Application Support', 'orca'))
  } else {
    dirs.push(path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'orca'))
    dirs.push(path.join(process.env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'orca'))
  }
  return [...new Set(dirs)]
}

function findProfileStateDb(baseDir) {
  const profilesDir = path.join(baseDir, 'profiles')
  if (!fs.existsSync(profilesDir)) return null
  let entries = []
  try {
    entries = fs.readdirSync(profilesDir, { withFileTypes: true })
  } catch {
    return null
  }
  const candidates = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const file = path.join(profilesDir, entry.name, 'profile-state.db')
    try {
      const st = fs.statSync(file)
      if (st.isFile()) candidates.push({ file, mtimeMs: st.mtimeMs, isDefault: entry.name === 'local-default' })
    } catch {
      // skip
    }
  }
  if (candidates.length === 0) return null
  candidates.sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || b.mtimeMs - a.mtimeMs)
  return candidates[0].file
}

function lastNativeSessionId(record) {
  const explicit = record?.providerConversationTitle?.providerSessionId
  if (typeof explicit === 'string' && explicit.trim()) return explicit.trim()
  const chain = Array.isArray(record?.providerHandleChain) ? record.providerHandleChain : []
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const nativeId = chain[i]?.handle?.nativeId
    if (typeof nativeId === 'string' && nativeId.trim()) return nativeId.trim()
  }
  return null
}

/**
 * Read the active top-bar tab for a workspace from Orca's local profile state (read-only).
 * Maps chat tabs (structured-agent-session-<orcaSessionId>) to the provider session id.
 *
 * @param {string | null | undefined} workspaceId
 * @param {{ home?: string, baseDir?: string, profileDb?: string, domainDb?: string }} [options]
 * @returns {{ tabId: string, key: string, provider: string | null, providerSessionId: string | null } | null}
 */
/**
 * Watch Orca's profile/session state files and call onChange when they change.
 * @param {string | null | undefined} workspaceId
 * @param {() => void} onChange
 * @returns {() => void}
 */
function pickActiveTabFromGroups(groups, activeGroupId) {
  if (!Array.isArray(groups) || groups.length === 0) return ''
  const match =
    (activeGroupId && groups.find((g) => g && g.id === activeGroupId)) || groups[0]
  return typeof match?.activeTabId === 'string' ? match.activeTabId : ''
}

export function watchActiveSession(workspaceId, onChange, options = {}) {
  const home = options.home || os.homedir()
  const bases = options.baseDir ? [options.baseDir] : getOrcaBaseDirs(home)
  const watchers = []
  let cooldownTimer = null
  let pendingTrailing = false
  const emit = () => {
    infoCache.clear()
    try {
      onChange()
    } catch {
      // ignore listener errors
    }
  }
  const trigger = () => {
    if (!cooldownTimer) {
      // Leading edge fires immediately on the first DB write, then coalesces burst writes.
      emit()
      cooldownTimer = setTimeout(() => {
        cooldownTimer = null
        if (pendingTrailing) {
          pendingTrailing = false
          emit()
        }
      }, 20)
      cooldownTimer.unref?.()
      return
    }
    pendingTrailing = true
  }
  for (const base of bases) {
    if (!base) continue
    const profileDb = findProfileStateDbCached(base)
    const dirs = [profileDb ? path.dirname(profileDb) : null, base].filter(Boolean)
    let attached = false
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue
      try {
        const watcher = fs.watch(dir, { persistent: false }, (_event, filename) => {
          const name = String(filename || '')
          if (
            !name ||
            /^profile-state\.db(-wal)?$/.test(name) ||
            /^agent-session-domain\.db(-wal)?$/.test(name)
          ) {
            trigger()
          }
        })
        watcher.on('error', () => {})
        watchers.push(watcher)
        attached = true
      } catch {
        // ignore watch failures
      }
    }
    if (attached) break
  }
  return () => {
    if (cooldownTimer) clearTimeout(cooldownTimer)
    pendingTrailing = false
    for (const watcher of watchers) {
      try {
        watcher.close()
      } catch {
        // ignore
      }
    }
  }
}

export function getActiveSessionInfo(workspaceId, options = {}) {
  if (!workspaceId) return null
  const sqlite = loadSqlite()
  if (!sqlite) return null
  const home = options.home || os.homedir()
  const bases = options.baseDir ? [options.baseDir] : getOrcaBaseDirs(home)

  for (const base of bases) {
    if (!base) continue
    const profileDb = options.profileDb || findProfileStateDbCached(base)
    const domainDb = options.domainDb || path.join(base, 'agent-session-domain.db')
    if (!profileDb || !fs.existsSync(profileDb)) continue
    const stamps = fileStamps([
      profileDb,
      `${profileDb}-wal`,
      `${profileDb}-shm`,
      domainDb,
      `${domainDb}-wal`,
      `${domainDb}-shm`
    ])
    const cacheKey = `${base}|${workspaceId}`
    const cachedInfo = !options.bypassCache ? infoCache.get(cacheKey) : null
    if (cachedInfo && cachedInfo.stamps === stamps) return cachedInfo.info

    let payload = null
    const activeTabMap = {}
    const activeGroupMap = {}
    const tabGroupsMap = {}
    const tabsByWorktreeMap = {}
    const terminalLayoutsMap = {}
    try {
      const ps = new sqlite.DatabaseSync(profileDb, { readOnly: true })
      try {
        const row = ps.prepare('SELECT payload FROM profile_state_documents WHERE domain = ?').get('workspaceSession')
        payload = row?.payload ? JSON.parse(row.payload) : null
        if (payload?.activeTabIdByWorktree && typeof payload.activeTabIdByWorktree === 'object') {
          Object.assign(activeTabMap, payload.activeTabIdByWorktree)
        }
        if (payload?.activeGroupIdByWorktree && typeof payload.activeGroupIdByWorktree === 'object') {
          Object.assign(activeGroupMap, payload.activeGroupIdByWorktree)
        }
        if (payload?.tabGroups && typeof payload.tabGroups === 'object') {
          Object.assign(tabGroupsMap, payload.tabGroups)
        }
        if (payload?.tabsByWorktree && typeof payload.tabsByWorktree === 'object') {
          Object.assign(tabsByWorktreeMap, payload.tabsByWorktree)
        }
        if (payload?.terminalLayoutsByTabId && typeof payload.terminalLayoutsByTabId === 'object') {
          Object.assign(terminalLayoutsMap, payload.terminalLayoutsByTabId)
        }
        const partRows = ps
          .prepare('SELECT part_key, payload FROM profile_state_document_parts WHERE domain = ?')
          .all('workspaceSession')
        for (const part of partRows) {
          try {
            const keys = JSON.parse(part.part_key)
            if (!Array.isArray(keys) || keys.length !== 2) continue
            const parsedVal = part.payload ? JSON.parse(part.payload) : null
            if (keys[0] === 'activeTabIdByWorktree') activeTabMap[keys[1]] = parsedVal
            else if (keys[0] === 'activeGroupIdByWorktree') activeGroupMap[keys[1]] = parsedVal
            else if (keys[0] === 'tabGroups') tabGroupsMap[keys[1]] = parsedVal
            else if (keys[0] === 'tabsByWorktree') tabsByWorktreeMap[keys[1]] = parsedVal
            else if (keys[0] === 'terminalLayoutsByTabId') terminalLayoutsMap[keys[1]] = parsedVal
          } catch {
            // ignore malformed part
          }
        }
      } finally {
        try {
          ps.close()
        } catch {
          // ignore
        }
      }
    } catch {
      continue
    }
    if (!payload) continue

    const workspaceKey = String(workspaceId)
    const baseWorktreeKey = workspaceKey.split('::workspace:')[0]
    let tabId =
      pickActiveTabFromGroups(tabGroupsMap[workspaceKey], activeGroupMap[workspaceKey]) ||
      pickActiveTabFromGroups(tabGroupsMap[baseWorktreeKey], activeGroupMap[baseWorktreeKey]) ||
      activeTabMap[workspaceKey] ||
      activeTabMap[baseWorktreeKey] ||
      ''
    if (!tabId && payload.activeWorktreeId === workspaceKey) tabId = payload.activeTabId || ''
    if (!tabId) continue

    let provider = null
    let providerSessionId = null
    const m = /^structured-agent-session-(.+)$/.exec(tabId)
    if (m && fs.existsSync(domainDb)) {
      try {
        const ad = new sqlite.DatabaseSync(domainDb, { readOnly: true })
        try {
          const row = ad.prepare('SELECT record_json FROM agent_session_records WHERE session_id = ?').get(m[1])
          if (row?.record_json) {
            const record = JSON.parse(row.record_json)
            provider = record?.provider || null
            providerSessionId = lastNativeSessionId(record)
          }
        } finally {
          try {
            ad.close()
          } catch {
            // ignore
          }
        }
      } catch {
        // keep tab id even if provider record is unavailable
      }
    }

    let launchAgent = null
    let ptyId = null
    if (!m) {
      const tabs =
        (Array.isArray(tabsByWorktreeMap[workspaceKey]) ? tabsByWorktreeMap[workspaceKey] : null) ||
        (Array.isArray(tabsByWorktreeMap[baseWorktreeKey]) ? tabsByWorktreeMap[baseWorktreeKey] : [])
      const tab = tabs.find((item) => item && item.id === tabId)
      if (tab) {
        if (typeof tab.launchAgent === 'string' && tab.launchAgent.trim()) {
          launchAgent = tab.launchAgent.trim()
        }
        const layout = terminalLayoutsMap[tabId]
        const activeLeaf = layout?.activeLeafId
        const leafPty = activeLeaf && layout?.ptyIdsByLeafId ? layout.ptyIdsByLeafId[activeLeaf] : null
        if (typeof leafPty === 'string' && leafPty.trim()) ptyId = leafPty.trim()
        else if (typeof tab.ptyId === 'string' && tab.ptyId.trim()) ptyId = tab.ptyId.trim()
      }
    }

    const info = {
      tabId,
      key: `${workspaceKey}|${tabId}|${providerSessionId || ptyId || ''}`,
      provider,
      providerSessionId,
      launchAgent,
      ptyId
    }
    infoCache.set(cacheKey, { stamps, info })
    return info
  }
  return null
}
