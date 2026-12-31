import path from 'node:path'

const PATH_OR_FILE_EXT_RE = /(?:[A-Za-z]:[\\/][^\s"'`<>|*?()[\]]+|(?:[\w.\-\u4e00-\u9fa5]+[\\/])+[\w.\-\u4e00-\u9fa5]+|[\w.\-\u4e00-\u9fa5]{2,}\.(?:docx|doc|pdf|xlsx|xlsm|xls|pptx|ppt|md|html|htm|png|jpg|jpeg|webp|svg|csv|tsv|json|drawio|excalidraw|py|sh|ps1|ts|tsx|js|mjs))/gi
const FILE_URL_RE = /file:\/\/[^\s"'`<>\]\r\n]+/gi
const QUOTED_ABS_PATH_RE = /([`"'])((?:[A-Za-z]:[\\/]|\/)[^`"'\r\n<>|*?]+?\.[A-Za-z0-9]{1,8})\1/g
const BOT_EXTERNAL_IGNORE_RE = /(?:^|[\\/])(?:\.orca|\.gemini|\.agents|\.codex|\.claude|\.qoder(?:-cn)?|agy-sessions|chat-scratch|AppData|node_modules|\.git|__pycache__|Temp)(?:[\\/]|$)|^\/tmp(?:\/|$)/i
const BOT_MENTION_IGNORE_RE = /(?:^|[\\/])(?:\.orca|\.gemini|\.agents|\.codex|\.claude|\.qoder(?:-cn)?|agy-sessions|chat-scratch|node_modules|\.git|__pycache__)(?:[\\/]|$)/i
const UNSAFE_EXTERNAL_EXT_RE = /\.(?:exe|bat|cmd|com|msi|ps1|sh|vbs|vbe|js|jse|wsf|wsh|scr|pif|dll|sys)$/i

export function isBotWorkspace(workspacePath) {
  return /(?:^|[\\/])\.orca[\\/]bots[\\/][^\\/]+(?:[\\/]|$)/i.test(String(workspacePath || ''))
}

export function isBotDeliverableCommandPath(workspacePath, absPath) {
  if (!isBotWorkspace(workspacePath) || !absPath) return false
  return !BOT_EXTERNAL_IGNORE_RE.test(absPath) && !UNSAFE_EXTERNAL_EXT_RE.test(absPath)
}

export function isBotDeliverableMentionPath(workspacePath, absPath) {
  if (!isBotWorkspace(workspacePath) || !absPath) return false
  return !BOT_MENTION_IGNORE_RE.test(absPath) && !UNSAFE_EXTERNAL_EXT_RE.test(absPath)
}

export function isPathInsideDir(baseDir, targetPath) {
  if (!baseDir || !targetPath) return false
  const rel = path.relative(baseDir, targetPath)
  return Boolean(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
}

export function parseFileUrlToPath(rawUrl) {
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
 * Normalize a path for case-insensitive comparison on Windows.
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
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  text = text.replace(/\[([^\]]+)\]\([^)]*$/g, '$1')
  let strippedLeadingLink = false
  text = text.replace(/^(?:\s*(?:file|https?):\/\/[^\s)]+\)?|\s*[^(\s]*[\\/][^()\s]+\))\s*/i, () => {
    strippedLeadingLink = true
    return ''
  })
  while (/^\s*[^(\s]*[\\/][^()\s]+\)\s*/.test(text)) {
    strippedLeadingLink = true
    text = text.replace(/^\s*[^(\s]*[\\/][^()\s]+\)\s*/, '')
  }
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

export function extractTranscriptCwd(content) {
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
