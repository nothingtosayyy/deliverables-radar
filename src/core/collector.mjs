import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { isHardIgnoredPath } from './classifier.mjs'
import { discoverAgentTranscripts } from './agents/locator.mjs'
import { discoverOpencodeCandidates, parseOpencodeTranscript } from './agents/opencode.mjs'

const PATH_OR_FILE_EXT_RE = /(?:[A-Za-z]:[\\/][^\s"'`<>|*?()[\]]+|(?:[\w.\-\u4e00-\u9fa5]+[\\/])+[\w.\-\u4e00-\u9fa5]+|[\w.\-\u4e00-\u9fa5]{2,}\.(?:docx|doc|pdf|xlsx|xlsm|xls|pptx|ppt|md|html|htm|png|jpg|jpeg|webp|svg|csv|tsv|json|drawio|excalidraw|py|sh|ps1|ts|tsx|js|mjs))/gi
const FILE_URL_RE = /file:\/\/[^\s"'`<>\]\r\n]+/gi
const QUOTED_ABS_PATH_RE = /([`"'])((?:[A-Za-z]:[\\/]|\/)[^`"'\r\n<>|*?]+?\.[A-Za-z0-9]{1,8})\1/g
const BOT_EXTERNAL_IGNORE_RE = /(?:^|[\\/])(?:\.orca|\.gemini|\.agents|\.codex|\.claude|\.qoder(?:-cn)?|agy-sessions|chat-scratch|AppData|node_modules|\.git|__pycache__|Temp)(?:[\\/]|$)|^\/tmp(?:\/|$)/i
const BOT_MENTION_IGNORE_RE = /(?:^|[\\/])(?:\.orca|\.gemini|\.agents|\.codex|\.claude|\.qoder(?:-cn)?|agy-sessions|chat-scratch|node_modules|\.git|__pycache__)(?:[\\/]|$)/i
const UNSAFE_EXTERNAL_EXT_RE = /\.(?:exe|bat|cmd|com|msi|ps1|sh|vbs|vbe|js|jse|wsf|wsh|scr|pif|dll|sys)$/i

export function isBotWorkspace(workspacePath) {
  return /(?:^|[\\/])\.orca[\\/]bots[\\/][^\\/]+(?:[\\/]|$)/i.test(String(workspacePath || ''))
}

function isBotDeliverableCommandPath(workspacePath, absPath) {
  if (!isBotWorkspace(workspacePath) || !absPath) return false
  return !BOT_EXTERNAL_IGNORE_RE.test(absPath) && !UNSAFE_EXTERNAL_EXT_RE.test(absPath)
}

function isBotDeliverableMentionPath(workspacePath, absPath) {
  if (!isBotWorkspace(workspacePath) || !absPath) return false
  return !BOT_MENTION_IGNORE_RE.test(absPath) && !UNSAFE_EXTERNAL_EXT_RE.test(absPath)
}

function isPathInsideDir(baseDir, targetPath) {
  if (!baseDir || !targetPath) return false
  const rel = path.relative(baseDir, targetPath)
  return Boolean(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
}

function parseFileUrlToPath(rawUrl) {
  let cleaned = String(rawUrl || '').replace(/[`"'\]}.,;:!?，。；：！？]+$/g, '')
  while (cleaned.endsWith(')')) {
    const opens = (cleaned.match(/\(/g) || []).length
    const closes = (cleaned.match(/\)/g) || []).length
    if (closes > opens) cleaned = cleaned.slice(0, -1)
    else break
  }
  if (!cleaned) return ''
  let decoded = cleaned
  try {
    decoded = decodeURIComponent(cleaned)
  } catch {
    decoded = cleaned
  }
  if (/^file:\/\/(?:localhost)?\/[A-Za-z]:/i.test(decoded)) {
    return decoded.replace(/^file:\/\/(?:localhost)?\//i, '')
  }
  if (/^file:\/\/\/+/i.test(decoded)) {
    return decoded.replace(/^file:\/\/\/+/i, '/')
  }
  if (/^file:\/\/[^/]/i.test(decoded)) {
    return decoded.replace(/^file:/i, '').replace(/\//g, '\\')
  }
  return ''
}

/**
 * Return platform-aware candidate root directories where Antigravity/Orca stores session transcripts.
 * @returns {string[]}
 */
export function getDefaultSessionRoots(homeDir) {
  const home = homeDir || os.homedir()
  const roots = []
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
    roots.push(path.join(appData, 'orca', 'agy-sessions'))
  } else if (process.platform === 'darwin') {
    roots.push(path.join(home, 'Library', 'Application Support', 'orca', 'agy-sessions'))
  } else {
    const xdg = process.env.XDG_CONFIG_HOME || path.join(home, '.config')
    roots.push(path.join(xdg, 'orca', 'agy-sessions'))
  }
  roots.push(path.join(home, '.gemini', 'antigravity'))
  roots.push(path.join(home, '.gemini', 'antigravity-cli'))
  return roots
}

/**
 * Root directory where Qoder CLI stores per-workspace session transcripts.
 * @returns {string[]}
 */
export function getDefaultQoderSessionRoots(homeDir) {
  return [path.join(homeDir || os.homedir(), '.qoder', 'projects')]
}

function collectQoderTranscripts(projectsRoot, out) {
  let projectDirs = []
  try {
    projectDirs = fs.readdirSync(projectsRoot, { withFileTypes: true })
  } catch {
    return
  }
  for (const dir of projectDirs) {
    if (!dir.isDirectory()) continue
    const full = path.join(projectsRoot, dir.name)
    let files = []
    try {
      files = fs.readdirSync(full)
    } catch {
      continue
    }
    for (const f of files) {
      if (!f.endsWith('.jsonl')) continue
      const tr = path.join(full, f)
      try {
        const st = fs.statSync(tr)
        if (st.isFile()) {
          out.push({ transcriptPath: tr, conversationId: f.slice(0, -'.jsonl'.length), mtimeMs: st.mtimeMs })
        }
      } catch {
        // skip unreadable files
      }
    }
  }
}

/**
 * Normalize paths for cross-platform case/separator comparison.
 * @param {string} p
 * @returns {string}
 */
export function normalizePathKey(p) {
  const resolved = path.resolve(p).replace(/\\/g, '/')
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

/**
 * Strip Antigravity XML wrappers from USER_INPUT content to reveal the actual user prompt.
 * @param {string} raw
 * @returns {string}
 */
export function extractCleanUserPrompt(raw) {
  if (!raw || typeof raw !== 'string') return ''
  const reqMatch = raw.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i)
  if (reqMatch) return reqMatch[1].trim()
  return raw
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '')
    .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/gi, '')
    .trim()
}

/**
 * Extract candidate file paths/names from arbitrary text (tool args, command lines, model response).
 * @param {string} text
 * @returns {string[]}
 */
export function extractFileTokensFromText(text) {
  if (!text || typeof text !== 'string') return []
  const out = []
  const seen = new Set()
  const addToken = (tok) => {
    const cleaned = String(tok || '').trim()
    if (!cleaned || cleaned.length < 3) return
    if (/^https?:\/\//i.test(cleaned)) return
    if (!seen.has(cleaned)) {
      seen.add(cleaned)
      out.push(cleaned)
    }
  }
  const strippedUrls = text.replace(FILE_URL_RE, (rawUrl) => {
    const parsedPath = parseFileUrlToPath(rawUrl)
    if (parsedPath) addToken(parsedPath)
    return ' '
  })
  const strippedQuotes = strippedUrls.replace(QUOTED_ABS_PATH_RE, (_full, _q, innerPath) => {
    addToken(innerPath)
    return ' '
  })
  const matches = strippedQuotes.match(PATH_OR_FILE_EXT_RE) || []
  for (const m of matches) {
    const cleaned = m.replace(/^[`"'([{]+|[`"')\]}.,;:!?，。；：！？]+$/g, '')
    addToken(cleaned)
  }
  return out
}

/**
 * Clean a raw response line into a concise, link-free deliverable snippet.
 * Strips complete and truncated Markdown links, bare URLs, and dangling absolute path fragments.
 * @param {string} rawLine
 * @param {string} [fileName]
 * @returns {string}
 */
export function cleanResponseSnippet(rawLine, fileName = '') {
  if (!rawLine) return ''
  let text = String(rawLine)
  // Unwrap complete Markdown links: [label](url) -> label
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  // Unwrap truncated Markdown links whose closing ')' was cut off at line end
  text = text.replace(/\[([^\]]+)\]\([^)]*$/g, '$1')
  // Track whether a leading truncated link/path fragment (e.g. "/dir/a.md) 与 ...") was stripped
  let strippedLeadingLink = false
  text = text.replace(/^(?:\s*(?:file|https?):\/\/[^\s)]+\)?|\s*[^(\s]*[\\/][^()\s]+\))\s*/i, () => {
    strippedLeadingLink = true
    return ''
  })
  while (/^\s*[^(\s]*[\\/][^()\s]+\)\s*/.test(text)) {
    strippedLeadingLink = true
    text = text.replace(/^\s*[^(\s]*[\\/][^()\s]+\)\s*/, '')
  }
  // Remove inline file:// or http(s):// URLs and bare Windows/POSIX absolute paths
  text = text
    .replace(/(?:file|https?):\/\/[^\s)]+\)?/gi, ' ')
    .replace(/[A-Za-z]:[\\/][^\s),;，；]+\)?/g, ' ')
    .replace(/[*_`>#]/g, ' ')
    .replace(/^\s*[-•*]\s+/, '')
    .replace(/^\s*[·:：,，、;；)\]]+\s*/, '')
  if (strippedLeadingLink) {
    text = text.replace(/^\s*(?:与|和|及|and)\s+/i, '')
  }
  let clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  // Avoid repeating just the bare filename with surrounding punctuation/quotes
  const normBare = (s) =>
    String(s || '')
      .replace(/[\s。.,，、:：;；!！?？()（）「」『』"'`]/g, '')
      .toLowerCase()
  const bareTarget = normBare(fileName)
  const bareClean = normBare(clean)
  if (bareClean.length < 3 || (bareTarget && bareClean === bareTarget)) return ''
  if (clean.length > 76) {
    clean = `${clean.slice(0, 73)}...`
  }
  return clean
}

/**
 * Extract a concise acceptance snippet near a mentioned filename inside the model's final response.
 * @param {string} responseText
 * @param {string} fileName
 * @returns {string}
 */
export function extractSnippetForFile(responseText, fileName) {
  if (!responseText || !fileName) return ''
  const lines = responseText.split(/\r?\n/)
  const target = fileName.toLowerCase()
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (!line.toLowerCase().includes(target)) continue
    const clean = cleanResponseSnippet(line, fileName)
    if (clean) return clean
  }
  return ''
}

/**
 * Find the most recent Antigravity or Qoder CLI transcript matching the active workspace.
 * @param {string} workspacePath
 * @param {{ sessionRoots?: string[], qoderRoots?: string[], maxCandidates?: number }} [options]
 * @returns {{ transcriptPath: string, conversationId: string, mtimeMs: number } | null}
 */
function extractTranscriptCwd(content) {
  if (!content) return null
  const lines = content.split(/\r?\n/).slice(0, 60)
  for (const line of lines) {
    if (!line || !line.includes('"cwd"')) continue
    try {
      const rec = JSON.parse(line)
      const cwd = rec?.cwd || rec?.payload?.cwd
      if (typeof cwd === 'string' && cwd.trim()) return cwd
    } catch {
      // skip non-JSON line
    }
  }
  return null
}

function findPreferredTranscriptFast(sessionId, homeDir) {
  const sid = String(sessionId || '').trim()
  if (!sid) return null
  const tryFile = (transcriptPath, conversationId, agentId, format) => {
    try {
      const st = fs.statSync(transcriptPath)
      if (!st.isFile()) return null
      return { transcriptPath, conversationId, mtimeMs: st.mtimeMs, agentId, format }
    } catch {
      return null
    }
  }
  // Antigravity: brain/<conversationId>/transcript.jsonl and agy-sessions/<slot>/brain/<conversationId>/...
  const legacyRoots = getDefaultSessionRoots(homeDir)
  for (const root of legacyRoots) {
    const direct = path.join(root, 'brain', sid, '.system_generated', 'logs', 'transcript.jsonl')
    const hit = tryFile(direct, sid, 'antigravity', 'auto')
    if (hit) return hit
    let slots = []
    try {
      slots = fs.readdirSync(root, { withFileTypes: true })
    } catch {
      slots = []
    }
    for (const slot of slots) {
      if (!slot.isDirectory()) continue
      const p = path.join(root, slot.name, 'brain', sid, '.system_generated', 'logs', 'transcript.jsonl')
      const slotHit = tryFile(p, sid, 'antigravity', 'auto')
      if (slotHit) return slotHit
    }
  }
  // Claude / Qoder / Qoder CN / CodeBuddy style projects
  const projectRoots = [
    [path.join(homeDir, '.qoder', 'projects'), 'qoder', 'claude-jsonl'],
    [path.join(homeDir, '.qoder-cn', 'projects'), 'qoder-cn', 'claude-jsonl'],
    [path.join(homeDir, '.claude', 'projects'), 'claude', 'claude-jsonl'],
    [path.join(homeDir, '.codebuddy', 'projects'), 'codebuddy', 'claude-jsonl'],
    [path.join(homeDir, '.qwen', 'projects'), 'qwen-code', 'auto'],
    [path.join(homeDir, '.qwen-code', 'projects'), 'qwen-code', 'auto']
  ]
  for (const [projectsRoot, agentId, format] of projectRoots) {
    let dirs = []
    try {
      dirs = fs.readdirSync(projectsRoot, { withFileTypes: true })
    } catch {
      continue
    }
    for (const dir of dirs) {
      if (!dir.isDirectory()) continue
      const hit = tryFile(path.join(projectsRoot, dir.name, `${sid}.jsonl`), sid, agentId, format)
      if (hit) return hit
    }
  }
  return null
}

export function findMatchingTranscript(workspacePath, options = {}) {
  if (!workspacePath) return null
  if (options.transcriptPath && fs.existsSync(options.transcriptPath)) {
    try {
      const st = fs.statSync(options.transcriptPath)
      const parts = options.transcriptPath.split(/[\\/]/)
      const conv =
        (parts.length >= 5 && parts[parts.length - 5] === 'brain') ||
        (parts.length >= 4 && parts[parts.length - 3] === '.system_generated')
          ? parts[parts.length - 4]
          : path.basename(options.transcriptPath).replace(/\.(jsonl(\.zst(d)?)?|json)$/i, '')
      return {
        transcriptPath: options.transcriptPath,
        conversationId: conv,
        mtimeMs: st.mtimeMs,
        agentId: 'direct',
        format: 'auto'
      }
    } catch {
      // fall through to discovery
    }
  }
  const homeDir = options.home || os.homedir()
  const useDefaultDiscovery = !options.sessionRoots && !options.qoderRoots
  if (useDefaultDiscovery && Array.isArray(options.preferredSessionIds) && options.preferredSessionIds.length > 0) {
    for (const sid of options.preferredSessionIds) {
      const fast = findPreferredTranscriptFast(sid, homeDir)
      if (fast) return fast
    }
    const fastSupported = ['antigravity', 'qoder', 'qoder-cn', 'claude', 'codebuddy', 'qwen-code'].includes(
      String(options.preferredProvider || '').toLowerCase()
    )
    if (options.requirePreferredSession && fastSupported) return null
  }
  const roots = options.sessionRoots || getDefaultSessionRoots(homeDir)
  const maxCandidates = options.maxCandidates || 24
  const wsNorm = normalizePathKey(workspacePath)
  const wsForward = path.resolve(workspacePath).replace(/\\/g, '/')
  const wsBack = path.resolve(workspacePath).replace(/\//g, '\\')
  const wsDoubleBack = wsBack.replace(/\\/g, '\\\\')
  const patterns = [wsForward, wsBack, wsDoubleBack]
    .filter(Boolean)
    .map((s) => (process.platform === 'win32' ? s.toLowerCase() : s))

  /** @type {{ transcriptPath: string, conversationId: string, mtimeMs: number }[]} */
  const found = []

  for (const root of roots) {
    if (!root || !fs.existsSync(root)) continue
    const brainRoot = path.join(root, 'brain')
    if (fs.existsSync(brainRoot)) {
      collectBrainTranscripts(brainRoot, found)
    } else {
      // agy-sessions/<slot>/brain/<convId>
      let slots = []
      try {
        slots = fs.readdirSync(root, { withFileTypes: true })
      } catch {
        continue
      }
      for (const slot of slots) {
        if (!slot.isDirectory()) continue
        const subBrain = path.join(root, slot.name, 'brain')
        if (fs.existsSync(subBrain)) {
          collectBrainTranscripts(subBrain, found)
        }
      }
    }
  }

  const qoderRoots = options.qoderRoots || (options.sessionRoots ? [] : getDefaultQoderSessionRoots(homeDir))
  for (const root of qoderRoots) {
    if (root && fs.existsSync(root)) collectQoderTranscripts(root, found)
  }
  if (!options.sessionRoots && !options.qoderRoots) {
    for (const item of discoverAgentTranscripts({ home: homeDir })) found.push(item)
    for (const item of discoverOpencodeCandidates({ home: homeDir })) found.push(item)
  }

  if (Array.isArray(options.preferredSessionIds) && options.preferredSessionIds.length > 0) {
    for (const sid of options.preferredSessionIds) {
      const target = String(sid || '').toLowerCase()
      if (!target) continue
      const match = found
        .filter((item) => item.conversationId && String(item.conversationId).toLowerCase() === target)
        .sort((a, b) => b.mtimeMs - a.mtimeMs)[0]
      if (match) return match
      const fast = findPreferredTranscriptFast(sid, homeDir)
      if (fast) return fast
    }
  }
  if (options.requirePreferredSession) return null

  found.sort((a, b) => b.mtimeMs - a.mtimeMs)
  const slice = found.slice(0, maxCandidates)

  const checkInsideWorkspace = (p) => {
    if (!p || typeof p !== 'string') return false
    const expanded = cleanQuotedArg(p)
    if (!path.isAbsolute(expanded)) return false
    const rel = path.relative(path.resolve(workspacePath), path.resolve(expanded))
    return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel)
  }

  let bestFallback = null
  for (const item of slice) {
    if (item.format === 'opencode-sqlite') {
      if (item.workspacePath && normalizePathKey(item.workspacePath) === wsNorm) return item
      continue
    }
    try {
      const content = readTranscriptRaw(item.transcriptPath)
      if (!content) continue
      const declaredCwd = extractTranscriptCwd(content)
      if (declaredCwd && normalizePathKey(declaredCwd) !== wsNorm) continue
      const haystack = process.platform === 'win32' ? content.toLowerCase() : content
      if (!patterns.some((p) => haystack.includes(p)) && !haystack.includes(wsNorm)) {
        continue
      }

      let insideToolHits = 0
      let outsideToolHits = 0
      for (const rawLine of content.split(/\r?\n/)) {
        if (!rawLine.trim()) continue
        try {
          const step = JSON.parse(rawLine)
          for (const candidate of extractRecordToolPaths(step)) {
            if (checkInsideWorkspace(candidate)) insideToolHits += 1
            else if (path.isAbsolute(cleanQuotedArg(candidate))) outsideToolHits += 1
          }
        } catch {
          // ignore malformed line
        }
      }

      // A transcript from another workspace whose tools only edit outside files should not hijack this workspace.
      if (insideToolHits > 0) return item
      if (outsideToolHits >= 2) continue
      if (!bestFallback) bestFallback = item
    } catch {
      // ignore unreadable transcripts
    }
  }
  return bestFallback
}

function extractRecordToolPaths(step) {
  const out = []
  if (Array.isArray(step?.tool_calls)) {
    for (const tc of step.tool_calls) {
      const args = tc?.args || {}
      for (const k of ['Path', 'path', 'TargetFile', 'file_path']) {
        if (typeof args[k] === 'string' && args[k].trim()) out.push(args[k])
      }
    }
  }
  const content = step?.message && Array.isArray(step.message.content) ? step.message.content : null
  if (content) {
    for (const block of content) {
      if (block?.type === 'tool_use' && block.input) {
        for (const k of ['file_path', 'path', 'Path', 'TargetFile', 'notebook_path']) {
          if (typeof block.input[k] === 'string' && block.input[k].trim()) out.push(block.input[k])
        }
      } else if (
        block &&
        typeof block === 'object' &&
        ['toolCall', 'tool_call', 'function_call'].includes(block.type)
      ) {
        const rawArgs = block.arguments || block.input || block.args || {}
        const args = typeof rawArgs === 'string' ? safeParseJson(rawArgs) : rawArgs
        for (const k of ['file_path', 'path', 'Path', 'TargetFile', 'filePath']) {
          if (typeof args?.[k] === 'string' && args[k].trim()) out.push(args[k])
        }
      }
    }
  }
  const payload = step?.payload
  if (payload && typeof payload === 'object') {
    if (payload.type === 'function_call' || payload.type === 'custom_tool_call') {
      let args = {}
      try {
        args = typeof payload.arguments === 'string' ? JSON.parse(payload.arguments) : payload.arguments || {}
      } catch {
        args = {}
      }
      for (const k of ['file_path', 'path', 'Path', 'TargetFile']) {
        if (typeof args[k] === 'string' && args[k].trim()) out.push(args[k])
      }
      const patchText = payload.input || args.patch || args.input
      if (typeof patchText === 'string') out.push(...extractPatchPaths(patchText))
    }
  }
  if (Array.isArray(step?.messages)) {
    for (const msg of step.messages) {
      const calls = msg?.toolCalls || msg?.tool_calls
      if (!Array.isArray(calls)) continue
      for (const tc of calls) {
        const args = tc?.args || tc?.arguments || tc?.input || {}
        for (const k of ['file_path', 'path', 'Path', 'TargetFile', 'absolute_path']) {
          if (typeof args[k] === 'string' && args[k].trim()) out.push(args[k])
        }
      }
    }
  }
  return out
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

function collectBrainTranscripts(brainRoot, out) {
  let convs = []
  try {
    convs = fs.readdirSync(brainRoot, { withFileTypes: true })
  } catch {
    return
  }
  for (const conv of convs) {
    if (!conv.isDirectory()) continue
    const tr = path.join(brainRoot, conv.name, '.system_generated', 'logs', 'transcript.jsonl')
    try {
      const st = fs.statSync(tr)
      if (st.isFile()) {
        out.push({ transcriptPath: tr, conversationId: conv.name, mtimeMs: st.mtimeMs })
      }
    } catch {
      // skip
    }
  }
}

/**
 * Determine whether a transcript turn has finished (final assistant response without pending tool calls).
 * @param {any[]} turnSteps
 * @returns {boolean}
 */
export function isTurnCompleted(turnSteps) {
  if (!Array.isArray(turnSteps) || turnSteps.length === 0) return false
  let lastMeaningful = null
  for (let i = turnSteps.length - 1; i >= 0; i -= 1) {
    const s = turnSteps[i]
    if (!s || !s.type) continue
    if (s.type === 'SYSTEM' || s.type === 'TASK_BOUNDARY' || s.type === 'USER_SETTINGS_CHANGE') continue
    lastMeaningful = s
    break
  }
  if (!lastMeaningful) return false
  if (lastMeaningful.type !== 'PLANNER_RESPONSE') return false
  if (lastMeaningful.status && lastMeaningful.status !== 'DONE') return false
  if (Array.isArray(lastMeaningful.tool_calls) && lastMeaningful.tool_calls.length > 0) return false
  return typeof lastMeaningful.content === 'string' && lastMeaningful.content.trim().length > 0
}

/**
 * Parse a transcript.jsonl file and extract turns with tool writes, commands, and model summaries.
 * @param {string} transcriptPath
 * @param {{ onlyCompletedTurns?: boolean }} [options]
 * @returns {{
 *   userPrompt: string,
 *   turnStartedAtMs: number,
 *   turnCompletedAtMs: number,
 *   finalResponseText: string,
 *   toolWriteTokens: string[],
 *   commandTokens: string[],
 *   mentionedTokens: string[],
 *   turnScope: 'current' | 'recent_session',
 *   inProgress: boolean
 * } | null}
 */
export function parseLatestDeliverableTurn(transcriptPath, options = {}) {
  const parsed = readTranscriptTurns(transcriptPath)
  if (!parsed) return null
  const { turns, latestTurnComplete } = parsed
  const maxTurnIdx =
    options.onlyCompletedTurns && !latestTurnComplete ? turns.length - 2 : turns.length - 1
  if (maxTurnIdx < 0) {
    return {
      userPrompt: '',
      turnStartedAtMs: 0,
      turnCompletedAtMs: 0,
      finalResponseText: '',
      toolWriteTokens: [],
      commandTokens: [],
      mentionedTokens: [],
      turnScope: 'recent_session',
      inProgress: true
    }
  }

  const parsedTurns = turns.slice(0, maxTurnIdx + 1).map((t) => summarizeTurnSteps(t))
  if (options.currentTurnOnly) {
    const latest = parsedTurns[parsedTurns.length - 1]
    if (!latest) return null
    return {
      ...latest,
      turnScope: maxTurnIdx === turns.length - 1 ? 'current' : 'recent_session',
      inProgress: !latestTurnComplete
    }
  }
  for (let i = parsedTurns.length - 1; i >= 0; i -= 1) {
    const t = parsedTurns[i]
    const hasFiles =
      t.toolWriteTokens.length > 0 ||
      t.commandTokens.length > 0 ||
      t.mentionedTokens.length > 0
    if (hasFiles || i === 0) {
      return {
        ...t,
        turnScope: i === turns.length - 1 ? 'current' : 'recent_session',
        inProgress: !latestTurnComplete
      }
    }
  }
  return null
}

/**
 * Summarize every completed turn that references files, newest first.
 * @param {string} transcriptPath
 * @param {{ onlyCompletedTurns?: boolean, maxTurns?: number }} [options]
 * @returns {{
 *   inProgress: boolean,
 *   turns: Array<{
 *     userPrompt: string,
 *     turnStartedAtMs: number,
 *     turnCompletedAtMs: number,
 *     finalResponseText: string,
 *     toolWriteTokens: string[],
 *     commandTokens: string[],
 *     mentionedTokens: string[],
 *     turnScope: 'current' | 'recent_session'
 *   }>
 * } | null}
 */
export function parseDeliverableTurns(transcriptPath, options = {}) {
  const parsed = readTranscriptTurns(transcriptPath)
  if (!parsed) return null
  const { turns, latestTurnComplete } = parsed
  const maxTurnIdx =
    options.onlyCompletedTurns && !latestTurnComplete ? turns.length - 2 : turns.length - 1
  if (maxTurnIdx < 0) return { inProgress: true, turns: [] }

  const maxTurns = options.maxTurns ?? 24
  const out = []
  for (let i = maxTurnIdx; i >= 0 && out.length < maxTurns; i -= 1) {
    const t = summarizeTurnSteps(turns[i])
    out.push({
      ...t,
      turnId: String(i),
      turnScope: i === turns.length - 1 ? 'current' : 'recent_session'
    })
  }
  return { inProgress: !latestTurnComplete, turns: out }
}

function readTranscriptRaw(transcriptPath) {
  try {
    if (/\.(zst|zstd)$/i.test(transcriptPath)) {
      if (typeof zlib.zstdDecompressSync !== 'function') return null
      return zlib.zstdDecompressSync(fs.readFileSync(transcriptPath)).toString('utf8')
    }
    return fs.readFileSync(transcriptPath, 'utf8')
  } catch {
    return null
  }
}

function buildTurnsFromSteps(normalizedSteps) {
  /** @type {any[][]} */
  const turns = []
  /** @type {any[]} */
  let current = []
  for (const step of normalizedSteps) {
    if (!step || typeof step !== 'object') continue
    if (step.type === 'USER_INPUT' && current.length > 0) {
      turns.push(current)
      current = [step]
    } else {
      current.push(step)
    }
  }
  if (current.length > 0) turns.push(current)
  if (turns.length === 0) return null
  return { turns, latestTurnComplete: isTurnCompleted(turns[turns.length - 1]) }
}

function readTranscriptTurns(transcriptPath) {
  if (transcriptPath && transcriptPath.startsWith('opencode-sqlite://')) {
    const parsed = parseOpencodeTranscript(transcriptPath)
    if (!parsed.ok || !parsed.steps) return null
    return buildTurnsFromSteps(parsed.steps)
  }
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return null
  const raw = readTranscriptRaw(transcriptPath)
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const obj = JSON.parse(trimmed)
      const rows = Array.isArray(obj)
        ? obj
        : Array.isArray(obj?.messages)
          ? obj.messages
          : Array.isArray(obj?.history)
            ? obj.history
            : Array.isArray(obj?.events)
              ? obj.events
              : null
      if (rows) {
        const hasGemini = rows.some(
          (m) => m && typeof m === 'object' && ['gemini', 'model'].includes(String(m.type || '').toLowerCase())
        )
        return buildTurnsFromSteps(hasGemini ? normalizeGeminiSteps(rows) : normalizeGenericSteps(rows))
      }
    } catch {
      // fall through to JSONL parsing
    }
  }

  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0)
  if (lines.length === 0) return null

  /** @type {any[]} */
  const steps = []
  for (const line of lines) {
    try {
      steps.push(JSON.parse(line))
    } catch {
      // ignore malformed trailing line while streaming
    }
  }
  if (steps.length === 0) return null

  const isCodexStyle = steps.some(
    (s) => s && typeof s === 'object' && (s.type === 'session_meta' || s.type === 'response_item' || s.type === 'event_msg')
  )
  if (isCodexStyle) return buildTurnsFromSteps(normalizeCodexSteps(steps))

  const isQoderStyle = steps.some(
    (s) => (s?.type === 'user' || s?.type === 'assistant') && s.message && typeof s.message === 'object' && s.message.role
  )
  if (isQoderStyle) return buildTurnsFromSteps(normalizeQoderSteps(steps))

  const isGenericStyle = steps.some(
    (s) =>
      s &&
      typeof s === 'object' &&
      ((s.type === 'message' && s.message && typeof s.message === 'object') ||
        (typeof s.role === 'string' && (typeof s.content === 'string' || Array.isArray(s.content))) ||
        (typeof s.type === 'string' &&
          (/^(user|assistant|agent|tool|turn|session|message)[./]/i.test(s.type) || /\.message$/i.test(s.type))))
  )
  return buildTurnsFromSteps(isGenericStyle ? normalizeGenericSteps(steps) : steps)
}

function normalizeQoderSteps(steps) {
  const out = []
  let skipSyntheticTurn = false
  for (const step of steps) {
    if (!step || typeof step !== 'object') continue
    if (step.isSidechain === true) continue
    const ts = step.timestamp || step.created_at
    if (step.type === 'user' && step.message) {
      const c = step.message.content
      if (typeof c === 'string') {
        if (c.trim().startsWith('[Deliverables Radar]')) {
          skipSyntheticTurn = true
          continue
        }
        skipSyntheticTurn = false
        if (c.trim()) out.push({ type: 'USER_INPUT', content: c, created_at: ts })
      } else if (Array.isArray(c)) {
        const hasToolResult = c.some((b) => b?.type === 'tool_result')
        if (hasToolResult) continue
        const text = c
          .filter((b) => b?.type === 'text' && typeof b.text === 'string')
          .map((b) => b.text)
          .join('\n')
        if (text.trim().startsWith('[Deliverables Radar]')) {
          skipSyntheticTurn = true
          continue
        }
        skipSyntheticTurn = false
        if (text.trim()) out.push({ type: 'USER_INPUT', content: text, created_at: ts })
      }
    } else if (step.type === 'assistant' && step.message) {
      if (skipSyntheticTurn) continue
      const c = step.message.content
      if (!Array.isArray(c)) continue
      const text = c
        .filter((b) => b?.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('\n')
      const toolCalls = c
        .filter((b) => b?.type === 'tool_use')
        .map((b) => ({ name: b.name, args: b.input || {} }))
      if (!text.trim() && toolCalls.length === 0) continue
      const done = toolCalls.length === 0 && step.message.stop_reason !== 'tool_use'
      out.push({
        type: 'PLANNER_RESPONSE',
        content: text,
        tool_calls: toolCalls,
        status: done ? 'DONE' : 'RUNNING',
        created_at: ts
      })
    }
  }
  return out
}

function normalizeCodexSteps(steps) {
  const out = []
  let skipSynthetic = false
  let lastAssistantText = ''
  let pendingUser = null
  const pushUser = (text, ts, kind) => {
    if (text.startsWith('[Deliverables Radar]')) {
      skipSynthetic = true
      return
    }
    if (pendingUser && !pendingUser.paired && pendingUser.kind !== kind && pendingUser.text === text) {
      pendingUser.paired = true
      return
    }
    pendingUser = { text, kind, paired: false }
    skipSynthetic = false
    lastAssistantText = ''
    out.push({ type: 'USER_INPUT', content: text, created_at: ts })
  }
  for (const rec of steps) {
    if (!rec || typeof rec !== 'object') continue
    const payload = rec.payload || {}
    const ts = rec.timestamp || payload.timestamp
    if (rec.type === 'response_item' && payload.type === 'message') {
      const texts = Array.isArray(payload.content)
        ? payload.content
            .filter((c) => c && ['input_text', 'output_text', 'text'].includes(c.type) && typeof c.text === 'string')
            .map((c) => c.text)
            .join('\n')
        : ''
      if (!texts.trim()) continue
      if (payload.role === 'user') {
        const t = texts.trim()
        if (/^<environment_context>|^# Context from my IDE setup|^<permissions/i.test(t)) continue
        pushUser(t, ts, 'response_item')
      } else if (payload.role === 'assistant') {
        pendingUser = null
        if (skipSynthetic) continue
        lastAssistantText = texts
        out.push({ type: 'PLANNER_RESPONSE', content: texts, tool_calls: [], status: 'DONE', created_at: ts })
      }
      continue
    }
    if (rec.type === 'response_item' && (payload.type === 'function_call' || payload.type === 'custom_tool_call')) {
      pendingUser = null
      if (skipSynthetic) continue
      const name = String(payload.name || '')
      let args = {}
      try {
        args = typeof payload.arguments === 'string' ? JSON.parse(payload.arguments) : payload.arguments || {}
      } catch {
        args = {}
      }
      const patchText = payload.input || args.patch || args.input || ''
      if (name.includes('patch') || (typeof patchText === 'string' && patchText.includes('*** Begin Patch'))) {
        const paths = extractPatchPaths(patchText)
        if (paths.length > 0) {
          out.push({
            type: 'PLANNER_RESPONSE',
            content: '',
            tool_calls: paths.map((p) => ({ name: 'write_file', args: { file_path: p } })),
            status: 'RUNNING',
            created_at: ts
          })
        }
      } else if (name.includes('shell') || name.includes('exec') || name.includes('command')) {
        const cmd = args.command || args.cmd || payload.input || ''
        out.push({
          type: 'PLANNER_RESPONSE',
          content: '',
          tool_calls: [{ name: 'command', args: { command: String(cmd) } }],
          status: 'RUNNING',
          created_at: ts
        })
      } else {
        out.push({
          type: 'PLANNER_RESPONSE',
          content: '',
          tool_calls: [{ name, args }],
          status: 'RUNNING',
          created_at: ts
        })
      }
      continue
    }
    if (rec.type === 'event_msg' && payload.type === 'user_message') {
      const msg = typeof payload.message === 'string' ? payload.message.trim() : ''
      if (!msg) continue
      pushUser(msg, ts, 'event_msg')
    } else if (rec.type === 'event_msg' && payload.type === 'task_complete') {
      pendingUser = null
      if (skipSynthetic) continue
      const content =
        (typeof payload.last_agent_message === 'string' && payload.last_agent_message.trim()) ||
        lastAssistantText ||
        'turn complete'
      out.push({ type: 'PLANNER_RESPONSE', content, tool_calls: [], status: 'DONE', created_at: ts })
    }
  }
  return out
}

function extractGeminiText(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .filter((b) => b && typeof b.text === 'string')
      .map((b) => b.text)
      .join('\n')
  }
  return ''
}

function normalizeGeminiSteps(messages) {
  const out = []
  let skipSynthetic = false
  for (const m of messages) {
    if (!m || typeof m !== 'object') continue
    const ts = m.timestamp || m.createdAt || m.created_at || m.time
    const type = String(m.type || m.role || '').toLowerCase()
    const text = extractGeminiText(m.content)
    if (type === 'user') {
      const t = text.trim()
      if (!t) continue
      if (t.startsWith('[Deliverables Radar]')) {
        skipSynthetic = true
        continue
      }
      skipSynthetic = false
      out.push({ type: 'USER_INPUT', content: t, created_at: ts })
    } else if (type === 'gemini' || type === 'model' || type === 'assistant') {
      if (skipSynthetic) continue
      const calls = Array.isArray(m.toolCalls) ? m.toolCalls : Array.isArray(m.tool_calls) ? m.tool_calls : []
      const toolCalls = calls.map((tc) => ({
        name: tc?.name || tc?.toolName || '',
        args: tc?.args || tc?.arguments || tc?.input || {}
      }))
      if (!text.trim() && toolCalls.length === 0) continue
      out.push({
        type: 'PLANNER_RESPONSE',
        content: text,
        tool_calls: toolCalls,
        status: toolCalls.length === 0 ? 'DONE' : 'RUNNING',
        created_at: ts
      })
    }
  }
  return out
}

function safeParseJson(text) {
  try {
    return JSON.parse(text)
  } catch {
    return {}
  }
}

function extractGenericText(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((block) => {
        if (typeof block === 'string') return block
        if (!block || typeof block !== 'object') return ''
        if (typeof block.text === 'string') return block.text
        if (typeof block.content === 'string') return block.content
        return ''
      })
      .filter(Boolean)
      .join('\n')
  }
  if (content && typeof content === 'object' && typeof content.text === 'string') return content.text
  return ''
}

function mapGenericCall(name, rawArgs) {
  const args = typeof rawArgs === 'string' ? safeParseJson(rawArgs) : rawArgs || {}
  return { name: String(name || ''), args }
}

function extractGenericToolCalls(content, holder) {
  const calls = []
  if (Array.isArray(content)) {
    for (const block of content) {
      if (!block || typeof block !== 'object') continue
      if (['toolCall', 'tool_call', 'tool_use', 'function_call', 'tool-invocation'].includes(block.type)) {
        const name = block.name || block.toolName || block.tool || ''
        const rawArgs = block.arguments ?? block.input ?? block.args ?? {}
        if (name) calls.push(mapGenericCall(name, rawArgs))
      }
    }
  }
  const rawList = holder?.toolCalls || holder?.tool_calls || holder?.toolRequests
  if (Array.isArray(rawList)) {
    for (const tc of rawList) {
      const name = tc?.name || tc?.toolName || tc?.function?.name || ''
      const rawArgs =
        tc?.arguments ?? tc?.input ?? tc?.args ?? tc?.function?.arguments ?? tc?.parameters ?? {}
      if (name) calls.push(mapGenericCall(name, rawArgs))
    }
  }
  if (holder?.function_call && typeof holder.function_call === 'object') {
    const fc = holder.function_call
    if (fc.name) calls.push(mapGenericCall(fc.name, fc.arguments ?? {}))
  }
  return calls
}

function normalizeGenericSteps(steps) {
  const out = []
  let skipSynthetic = false
  const pushUser = (text, ts) => {
    const t = String(text || '').trim()
    if (!t) return false
    if (t.startsWith('[Deliverables Radar]')) {
      skipSynthetic = true
      return false
    }
    skipSynthetic = false
    out.push({ type: 'USER_INPUT', content: t, created_at: ts })
    return true
  }

  for (const step of steps) {
    if (!step || typeof step !== 'object') continue
    const ts = step.timestamp ?? step.created_at ?? step.time

    const genericMsg =
      step.message && typeof step.message === 'object'
        ? step.message
        : typeof step.role === 'string'
          ? step
          : null
    if (genericMsg) {
      const msg = genericMsg
      const role = String(msg.role || '').toLowerCase()
      const text = extractGenericText(msg.content)
      if (role === 'user') {
        pushUser(text, ts)
        continue
      }
      if (role === 'assistant' || role === 'model' || role === 'gemini') {
        if (skipSynthetic) continue
        const toolCalls = extractGenericToolCalls(msg.content, msg)
        const finish = String(msg.stop_reason || msg.finish || '').toLowerCase()
        const finished = ['stop', 'end_turn', 'completed', 'complete'].includes(finish)
        if (!text.trim() && toolCalls.length === 0) continue
        if (toolCalls.length > 0) {
          out.push({ type: 'PLANNER_RESPONSE', content: '', tool_calls: toolCalls, status: 'RUNNING', created_at: ts })
        }
        if (text.trim() || toolCalls.length === 0) {
          out.push({
            type: 'PLANNER_RESPONSE',
            content: text,
            tool_calls: [],
            status: toolCalls.length === 0 || finished ? 'DONE' : 'RUNNING',
            created_at: ts
          })
        }
      }
      continue
    }

    const type = String(step.type || '')
    if (/^(user|assistant|agent|tool|turn|session|message)[./]/i.test(type) || /\.message$/i.test(type)) {
      const data = step.data && typeof step.data === 'object' ? step.data : step
      const text = extractGenericText(data.content ?? data.message ?? data.text ?? step.content)
      const lower = type.toLowerCase()
      if (lower.includes('user') && !lower.includes('tool')) {
        pushUser(text, ts)
        continue
      }
      if ((lower.includes('assistant') || lower.includes('agent') || lower.endsWith('.message')) && !lower.includes('tool')) {
        if (skipSynthetic) continue
        if (lower.includes('end') || lower.includes('complete') || lower.includes('status')) continue
        const toolCalls = extractGenericToolCalls(data.content, data)
        if (!text.trim() && toolCalls.length === 0) continue
        if (toolCalls.length > 0) {
          out.push({ type: 'PLANNER_RESPONSE', content: '', tool_calls: toolCalls, status: 'RUNNING', created_at: ts })
        }
        if (text.trim()) {
          out.push({
            type: 'PLANNER_RESPONSE',
            content: text,
            tool_calls: [],
            status: toolCalls.length === 0 ? 'DONE' : 'RUNNING',
            created_at: ts
          })
        }
        continue
      }
      if (
        lower.includes('tool') &&
        !lower.includes('result') &&
        !lower.includes('complete') &&
        !lower.includes('end')
      ) {
        if (skipSynthetic) continue
        const name = data.toolName || data.name || data.tool || ''
        const rawArgs = data.toolArgs ?? data.arguments ?? data.input ?? data.args ?? {}
        if (name) {
          out.push({
            type: 'PLANNER_RESPONSE',
            content: '',
            tool_calls: [mapGenericCall(name, rawArgs)],
            status: 'RUNNING',
            created_at: ts
          })
        }
      }
    }
  }
  return out
}

function timestampMs(value) {
  if (typeof value === 'number') {
    const ms = Math.abs(value) < 100_000_000_000 ? value * 1000 : value
    return Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? ms : 0
  }
  const ms = typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isFinite(ms) ? ms : 0
}

function summarizeTurnSteps(turnSteps) {
  let userPrompt = ''
  let turnStartedAtMs = 0
  let turnCompletedAtMs = 0
  let finalResponseText = ''
  /** @type {Set<string>} */
  const toolWriteTokens = new Set()
  /** @type {Set<string>} */
  const commandTokens = new Set()

  for (const step of turnSteps) {
    const ms = timestampMs(step.created_at)
    if (ms) turnCompletedAtMs = Math.max(turnCompletedAtMs, ms)
    if (step.type === 'USER_INPUT') {
      userPrompt = extractCleanUserPrompt(step.content || '')
      turnStartedAtMs = ms
      turnCompletedAtMs = ms
    }
    if (step.type === 'PLANNER_RESPONSE') {
      if (typeof step.content === 'string' && step.content.trim()) {
        finalResponseText = step.content
      }
      if (Array.isArray(step.tool_calls)) {
        for (const tc of step.tool_calls) {
          const name = String(tc.name || '').toLowerCase()
          const args = tc.args || {}
          if (name.includes('write') || name.includes('edit') || name.includes('create') || name.includes('save') || name.includes('patch')) {
            const p = args.Path || args.path || args.TargetFile || args.file_path || args.filePath
            if (typeof p === 'string' && p.trim()) {
              toolWriteTokens.add(cleanQuotedArg(p))
            }
          } else if (
            name.includes('command') ||
            name.includes('bash') ||
            name.includes('terminal') ||
            name.includes('shell') ||
            name.includes('exec')
          ) {
            const cmd = args.CommandLine || args.command || args.cmd || ''
            if (typeof cmd === 'string') {
              for (const tok of extractFileTokensFromText(cmd)) {
                commandTokens.add(tok)
              }
            }
          }
        }
      }
    }
    if (step.type === 'GENERIC' && typeof step.content === 'string') {
      if (/Created file|Applied \d+ edit|wrote to|saved to|exported to|交付文档|已生成|已写入|已导出/i.test(step.content)) {
        for (const tok of extractFileTokensFromText(step.content)) {
          commandTokens.add(tok)
        }
      }
    }
  }

  const mentionedTokens = extractFileTokensFromText(finalResponseText)
  return {
    userPrompt,
    turnStartedAtMs,
    turnCompletedAtMs,
    finalResponseText,
    toolWriteTokens: [...toolWriteTokens],
    commandTokens: [...commandTokens],
    mentionedTokens
  }
}

function synthesizeMissingFile(token, workspacePath, fallbackMtimeMs = 0) {
  if (!token || typeof token !== 'string') return null
  const expanded = cleanQuotedArg(token).trim()
  if (!expanded) return null
  let absPath = ''
  if (path.isAbsolute(expanded)) {
    absPath = expanded
  } else if (workspacePath && (/[\\/]/.test(expanded) || /\.[A-Za-z0-9]{1,8}$/.test(expanded))) {
    absPath = path.resolve(workspacePath, expanded)
  }
  if (!absPath) return null
  try {
    if (fs.existsSync(absPath)) return null
  } catch {
    // treat unreadable path as missing
  }
  return {
    absPath,
    relPath: workspacePath ? path.relative(workspacePath, absPath) : path.basename(absPath),
    name: path.basename(absPath),
    ext: path.extname(absPath).toLowerCase(),
    sizeBytes: 0,
    mtimeMs: fallbackMtimeMs || 0,
    missing: true
  }
}

function cleanQuotedArg(val) {
  let s = String(val).trim()
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    try {
      s = JSON.parse(s)
    } catch {
      s = s.slice(1, -1)
    }
  }
  return s
}

/**
 * Bounded recursive workspace file walk.
 * @param {string} workspacePath
 * @param {{ maxDepth?: number, maxFiles?: number, extraExcludes?: string[] }} [options]
 * @returns {{ absPath: string, relPath: string, name: string, ext: string, sizeBytes: number, mtimeMs: number }[]}
 */
export function scanWorkspaceFiles(workspacePath, options = {}) {
  if (!workspacePath || !fs.existsSync(workspacePath)) return []
  const maxDepth = options.maxDepth ?? 5
  const maxFiles = options.maxFiles ?? 3000
  const extraExcludes = options.extraExcludes || []
  const results = []

  /** @type {{ dir: string, depth: number }[]} */
  const queue = [{ dir: path.resolve(workspacePath), depth: 0 }]
  while (queue.length > 0 && results.length < maxFiles) {
    const next = queue.shift()
    if (!next) break
    let entries = []
    try {
      entries = fs.readdirSync(next.dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (results.length >= maxFiles) break
      const absPath = path.join(next.dir, entry.name)
      const relPath = path.relative(workspacePath, absPath)
      if (isHardIgnoredPath(relPath, extraExcludes, absPath)) continue
      if (entry.isDirectory()) {
        if (next.depth < maxDepth) {
          queue.push({ dir: absPath, depth: next.depth + 1 })
        }
      } else if (entry.isFile()) {
        try {
          const st = fs.statSync(absPath)
          results.push({
            absPath,
            relPath,
            name: entry.name,
            ext: path.extname(entry.name).toLowerCase(),
            sizeBytes: st.size,
            mtimeMs: st.mtimeMs
          })
        } catch {
          // ignore unreadable files
        }
      }
    }
  }

  return results
}

function buildFileIndex(wsFiles) {
  const byName = new Map()
  const byRel = new Map()
  const byAbs = new Map()
  for (const f of wsFiles) {
    byAbs.set(normalizePathKey(f.absPath), f)
    byRel.set(f.relPath.replace(/\\/g, '/').toLowerCase(), f)
    const nameKey = f.name.toLowerCase()
    if (!byName.has(nameKey)) byName.set(nameKey, [])
    byName.get(nameKey).push(f)
  }
  return { byName, byRel, byAbs, all: wsFiles }
}

function stripVersionSuffix(stem) {
  return String(stem).replace(/(?:[\s_\-.()（）]*v\d+(?:\.\d+)*)$/i, '').toLowerCase()
}

function fuzzyResolveToken(token, index) {
  let raw = String(token || '').trim()
  if (!raw) return null
  raw = raw.replace(/^[a-z][a-z0-9+.-]*:\/\/\//i, '')
  const norm = raw.replace(/\\+/g, '/')
  const parts = norm.split('/').filter(Boolean)
  if (parts.length === 0) return null
  const base = parts[parts.length - 1].toLowerCase()
  const ext = path.extname(base).toLowerCase()
  if (!ext) return null
  const stem = base.slice(0, -ext.length)
  const normStem = stripVersionSuffix(stem)
  if (stem.length < 4 || normStem.length < 4) return null
  const dirPart = parts.slice(0, -1).join('/').toLowerCase()
  let best = null
  let bestScore = 0
  for (const f of index.all || []) {
    if (f.ext !== ext) continue
    const fName = f.name.toLowerCase()
    const fStem = fName.slice(0, -ext.length)
    const fNorm = stripVersionSuffix(fStem)
    let score = 0
    if (fName === base) score = 100
    else if (fStem === stem) score = 95
    else if (fNorm === normStem) score = 90
    else if (fStem.startsWith(stem) || stem.startsWith(fNorm)) score = 75
    else if (normStem.length >= 6 && (fStem.includes(normStem) || normStem.includes(fNorm))) score = 60
    if (!score) continue
    const fRelDir = path.dirname(f.relPath.replace(/\\/g, '/')).replace(/\\/g, '/').toLowerCase()
    if (
      dirPart &&
      dirPart !== '.' &&
      fRelDir !== '.' &&
      (dirPart === fRelDir || dirPart.endsWith('/' + fRelDir) || fRelDir.endsWith('/' + dirPart))
    ) {
      score += 15
    }
    if (score > bestScore || (score === bestScore && best && f.mtimeMs > best.mtimeMs)) {
      best = f
      bestScore = score
    }
  }
  return best && bestScore >= 55 ? best : null
}

function resolveTokenInIndex(token, workspacePath, index) {
  if (!token) return null
  if (path.isAbsolute(token) && fs.existsSync(token)) {
    const resolvedAbs = path.resolve(token)
    const existing = index.byAbs.get(normalizePathKey(resolvedAbs))
    if (existing) return existing
    try {
      const st = fs.statSync(resolvedAbs)
      if (!st.isFile()) return null
      return {
        absPath: resolvedAbs,
        relPath: workspacePath ? path.relative(workspacePath, resolvedAbs) : path.basename(resolvedAbs),
        name: path.basename(resolvedAbs),
        ext: path.extname(resolvedAbs).toLowerCase(),
        sizeBytes: st.size,
        mtimeMs: st.mtimeMs
      }
    } catch {
      return null
    }
  }
  if (path.isAbsolute(token)) return null
  const relKey = token.replace(/\\/g, '/').toLowerCase()
  if (index.byRel.has(relKey)) return index.byRel.get(relKey)
  if (workspacePath) {
    const joined = path.resolve(workspacePath, token)
    if (fs.existsSync(joined)) {
      try {
        const st = fs.statSync(joined)
        if (st.isFile()) {
          return {
            absPath: joined,
            relPath: path.relative(workspacePath, joined),
            name: path.basename(joined),
            ext: path.extname(joined).toLowerCase(),
            sizeBytes: st.size,
            mtimeMs: st.mtimeMs
          }
        }
      } catch {
        // fall through to fuzzy match
      }
    }
  }
  if (/[\\/]/.test(token)) return null
  const matches = index.byName.get(path.basename(token).toLowerCase())
  if (matches?.length) return matches.length === 1 ? matches[0] : null
  return fuzzyResolveToken(token, index)
}

/**
 * Collect candidate deliverable files by combining Antigravity transcript signals,
 * explicit tool/MCP file hints, and workspace modified files.
 *
 * @param {{
 *   workspacePath: string,
 *   userPrompt?: string,
 *   explicitFiles?: string[],
 *   toolFiles?: Array<{ absPath: string, mtimeMs?: number }>,
 *   sessionRoots?: string[],
 *   scanAgySessions?: boolean,
 *   onlyCompletedTurns?: boolean,
 *   includeWorkspaceRecent?: boolean,
 *   extraExcludes?: string[],
 *   recentWindowHours?: number
 * }} params
 */
export function collectCandidateFiles(params) {
  const workspacePath = params.workspacePath ? path.resolve(params.workspacePath) : ''
  const extraExcludes = params.extraExcludes || []
  const scanAgy = params.scanAgySessions !== false
  const onlyCompletedTurns = params.onlyCompletedTurns === true

  const transcriptMatch =
    scanAgy && workspacePath
      ? findMatchingTranscript(workspacePath, {
          sessionRoots: params.sessionRoots,
          home: params.home,
          transcriptPath: params.transcriptPath,
          preferredSessionIds: params.preferredSessionIds,
          requirePreferredSession: params.requirePreferredSession,
          preferredProvider: params.preferredProvider
        })
      : null
  const currentTurnOnly = params.currentTurnOnly === true
  const allowWorkspaceFallback = params.allowWorkspaceFallback !== false
  const turn = transcriptMatch
    ? parseLatestDeliverableTurn(transcriptMatch.transcriptPath, { onlyCompletedTurns, currentTurnOnly })
    : null

  const userPrompt = params.userPrompt || turn?.userPrompt || ''
  const finalResponseText = turn?.finalResponseText || ''
  const turnWindowStart = turn
    ? turn.turnStartedAtMs ? turn.turnStartedAtMs - 10_000 : Number.POSITIVE_INFINITY
    : Date.now() - (params.recentWindowHours ?? 24) * 3600_000
  const turnWindowEnd =
    !turn?.inProgress && turn?.turnCompletedAtMs
      ? turn.turnCompletedAtMs + 10_000
      : Number.POSITIVE_INFINITY

  const wsFiles = workspacePath ? scanWorkspaceFiles(workspacePath, { extraExcludes }) : []
  const index = buildFileIndex(wsFiles)

  /** @type {Map<string, import('./classifier.mjs').CandidateFile>} */
  const candidates = new Map()

  const upsert = (fileInfo, flags = {}) => {
    const key = normalizePathKey(fileInfo.absPath)
    const prev = candidates.get(key)
    const snippet = flags.mentionedInResponse
      ? extractSnippetForFile(finalResponseText, fileInfo.name)
      : ''
    if (!prev) {
      candidates.set(key, {
        ...fileInfo,
        ...flags,
        responseSnippet: snippet || flags.responseSnippet
      })
    } else {
      candidates.set(key, {
        ...prev,
        ...flags,
        fromToolWrite: Boolean(prev.fromToolWrite || flags.fromToolWrite),
        fromCommand: Boolean(prev.fromCommand || flags.fromCommand),
        mentionedInResponse: Boolean(prev.mentionedInResponse || flags.mentionedInResponse),
        fromWorkspaceFallback: Boolean(
          (prev.fromWorkspaceFallback || flags.fromWorkspaceFallback) &&
            !prev.fromToolWrite &&
            !flags.fromToolWrite &&
            !prev.fromCommand &&
            !flags.fromCommand &&
            !prev.mentionedInResponse &&
            !flags.mentionedInResponse
        ),
        responseSnippet: prev.responseSnippet || snippet || flags.responseSnippet
      })
    }
  }

  const resolveToken = (token) => resolveTokenInIndex(token, workspacePath, index)

  if (turn) {
    for (const tok of turn.toolWriteTokens) {
      const resolved = resolveToken(tok) || synthesizeMissingFile(tok, workspacePath, turn.turnCompletedAtMs)
      if (resolved) upsert(resolved, { fromToolWrite: true })
    }
    for (const tok of turn.commandTokens) {
      const resolved = resolveToken(tok)
      // Treat command-referenced files as turn deliverables if inside workspace (or valid Bot external output) and touched in this turn
      if (resolved && workspacePath) {
        const inWs = isPathInsideDir(workspacePath, resolved.absPath)
        const allowedScope = inWs || isBotDeliverableCommandPath(workspacePath, resolved.absPath)
        if (allowedScope && resolved.mtimeMs >= turnWindowStart && resolved.mtimeMs <= turnWindowEnd) {
          upsert(resolved, { fromCommand: true })
        }
      }
    }
    for (const tok of turn.mentionedTokens) {
      const resolved = resolveToken(tok)
      if (resolved) {
        const allowedScope =
          !workspacePath ||
          isPathInsideDir(workspacePath, resolved.absPath) ||
          isBotDeliverableMentionPath(workspacePath, resolved.absPath)
        if (allowedScope) upsert(resolved, { mentionedInResponse: true })
      }
    }
  }

  for (const explicit of params.explicitFiles || []) {
    const resolved = resolveToken(explicit)
    if (resolved) upsert(resolved, { fromToolWrite: true, mentionedInResponse: true })
  }

  for (const tf of params.toolFiles || []) {
    const resolved = resolveToken(tf.absPath)
    if (resolved) upsert(resolved, { fromToolWrite: true })
  }

  // Turn-window modified workspace files (captures outputs generated by Python/Pandoc scripts)
  if (!onlyCompletedTurns || turn?.turnStartedAtMs) {
    for (const f of wsFiles) {
      if (f.mtimeMs >= turnWindowStart && f.mtimeMs <= turnWindowEnd) {
        upsert(f, { fromCommand: true })
      }
    }
  }

  // For sidebar workspace view, only include untouched workspace files when explicitly requested
  // OR when no transcript/explicit turn deliverables exist yet.
  let scope = turn ? turn.turnScope : 'workspace_recent'
  if (params.includeWorkspaceRecent) {
    const recent = [...wsFiles].sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 20)
    for (const f of recent) {
      upsert(f, { fromWorkspaceFallback: true })
    }
    if (!turn || (turn.toolWriteTokens.length === 0 && turn.commandTokens.length === 0)) {
      scope = 'workspace_recent'
    }
  } else if (allowWorkspaceFallback && candidates.size === 0 && wsFiles.length > 0 && !(onlyCompletedTurns && turn?.inProgress)) {
    scope = 'workspace_recent'
    const recent = [...wsFiles].sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 20)
    for (const f of recent) {
      upsert(f, { fromWorkspaceFallback: true })
    }
  }

  return {
    userPrompt,
    finalResponseText,
    conversationId: transcriptMatch?.conversationId || null,
    turnScope: /** @type {'current' | 'recent_session' | 'workspace_recent'} */ (scope),
    inProgress: Boolean(turn?.inProgress),
    candidates: [...candidates.values()]
  }
}

/**
 * Collect workspace candidate files grouped by the real transcript turns that produced them.
 * Newest turn first; production evidence takes precedence over later references.
 *
 * @param {{
 *   workspacePath: string,
 *   sessionRoots?: string[],
 *   qoderRoots?: string[],
 *   scanAgySessions?: boolean,
 *   onlyCompletedTurns?: boolean,
 *   extraExcludes?: string[],
 *   maxTurns?: number
 * }} params
 */
export function collectDeliverableTurnGroups(params) {
  const workspacePath = params.workspacePath ? path.resolve(params.workspacePath) : ''
  const extraExcludes = params.extraExcludes || []
  const scanSessions = params.scanAgySessions !== false
  const onlyCompletedTurns = params.onlyCompletedTurns === true

  const transcriptMatch =
    scanSessions && workspacePath
      ? findMatchingTranscript(workspacePath, {
          sessionRoots: params.sessionRoots,
          qoderRoots: params.qoderRoots,
          home: params.home,
          transcriptPath: params.transcriptPath,
          preferredSessionIds: params.preferredSessionIds,
          requirePreferredSession: params.requirePreferredSession,
          preferredProvider: params.preferredProvider
        })
      : null
  const parsed = transcriptMatch
    ? parseDeliverableTurns(transcriptMatch.transcriptPath, {
        onlyCompletedTurns,
        maxTurns: params.maxTurns ?? 12
      })
    : null

  const wsFiles = workspacePath ? scanWorkspaceFiles(workspacePath, { extraExcludes }) : []
  const index = buildFileIndex(wsFiles)
  const claimed = new Set()
  const groups = []
  const owners = new Map()
  for (const turn of parsed?.turns || []) {
    const start = turn.turnStartedAtMs ? turn.turnStartedAtMs - 10_000 : Number.POSITIVE_INFINITY
    const end = turn.turnCompletedAtMs ? turn.turnCompletedAtMs + 10_000 : Number.POSITIVE_INFINITY
    const produced = turn.toolWriteTokens.map((tok) =>
      resolveTokenInIndex(tok, workspacePath, index) || synthesizeMissingFile(tok, workspacePath, turn.turnCompletedAtMs)
    )
    produced.push(...wsFiles.filter((f) => f.mtimeMs >= start && f.mtimeMs <= end))
    for (const file of produced) {
      if (!file) continue
      const key = normalizePathKey(file.absPath)
      if (!owners.has(key)) owners.set(key, turn)
    }
  }

  for (const turn of parsed?.turns || []) {
    const windowStart = turn.turnStartedAtMs ? turn.turnStartedAtMs - 10_000 : Number.POSITIVE_INFINITY
    const windowEnd = turn.turnCompletedAtMs ? turn.turnCompletedAtMs + 10_000 : Number.POSITIVE_INFINITY
    /** @type {Map<string, import('./classifier.mjs').CandidateFile>} */
    const candidates = new Map()

    const add = (fileInfo, flags = {}) => {
      if (!fileInfo) return
      const key = normalizePathKey(fileInfo.absPath)
      if (claimed.has(key) || (owners.has(key) && owners.get(key) !== turn)) return
      const snippet = flags.mentionedInResponse ? extractSnippetForFile(turn.finalResponseText, fileInfo.name) : ''
      const prev = candidates.get(key)
      if (!prev) {
        candidates.set(key, { ...fileInfo, ...flags, responseSnippet: snippet })
        return
      }
      candidates.set(key, {
        ...prev,
        fromToolWrite: Boolean(prev.fromToolWrite || flags.fromToolWrite),
        fromCommand: Boolean(prev.fromCommand || flags.fromCommand),
        mentionedInResponse: Boolean(prev.mentionedInResponse || flags.mentionedInResponse),
        responseSnippet: prev.responseSnippet || snippet
      })
    }

    for (const tok of turn.toolWriteTokens) {
      const resolved =
        resolveTokenInIndex(tok, workspacePath, index) ||
        synthesizeMissingFile(tok, workspacePath, turn.turnCompletedAtMs || turn.turnStartedAtMs)
      add(resolved, { fromToolWrite: true })
    }
    for (const tok of turn.commandTokens) {
      const resolved = resolveTokenInIndex(tok, workspacePath, index)
      if (resolved && workspacePath) {
        const inWs = isPathInsideDir(workspacePath, resolved.absPath)
        const allowedScope = inWs || isBotDeliverableCommandPath(workspacePath, resolved.absPath)
        if (allowedScope && resolved.mtimeMs >= windowStart && resolved.mtimeMs <= windowEnd) {
          add(resolved, { fromCommand: true })
        }
      }
    }
    for (const tok of turn.mentionedTokens) {
      const resolved = resolveTokenInIndex(tok, workspacePath, index)
      if (resolved) {
        const allowedScope =
          !workspacePath ||
          isPathInsideDir(workspacePath, resolved.absPath) ||
          isBotDeliverableMentionPath(workspacePath, resolved.absPath)
        if (allowedScope) add(resolved, { mentionedInResponse: true })
      }
    }
    for (const f of wsFiles) {
      if (f.mtimeMs >= windowStart && f.mtimeMs <= windowEnd) {
        add(f, { fromCommand: true })
      }
    }

    for (const key of candidates.keys()) claimed.add(key)
    groups.push({ ...turn, candidates: [...candidates.values()] })
  }

  return {
    conversationId: transcriptMatch?.conversationId || null,
    inProgress: Boolean(parsed?.inProgress),
    userPrompt: groups[0]?.userPrompt || '',
    finalResponseText: groups[0]?.finalResponseText || '',
    groups,
    workspaceFiles: wsFiles
  }
}
