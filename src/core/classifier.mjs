import path from 'node:path'

/**
 * @typedef {'doc_report' | 'diagram_visual' | 'spreadsheet_data' | 'code_script' | 'general'} IntentKind
 * @typedef {'primary' | 'supporting' | 'archived' | 'process'} DeliverableTier
 *
 * @typedef {Object} CandidateFile
 * @property {string} absPath
 * @property {string} relPath
 * @property {string} name
 * @property {string} ext
 * @property {number} sizeBytes
 * @property {number} mtimeMs
 * @property {boolean} [fromToolWrite]
 * @property {boolean} [fromCommand]
 * @property {boolean} [mentionedInResponse]
 * @property {boolean} [fromWorkspaceFallback]
 * @property {string} [responseSnippet]
 * @property {boolean} [missing]
 *
 * @typedef {Object} ClassifiedDeliverable
 * @property {string} absPath
 * @property {string} relPath
 * @property {string} name
 * @property {string} ext
 * @property {string} formatLabel
 * @property {number} sizeBytes
 * @property {string} sizeLabel
 * @property {number} mtimeMs
 * @property {DeliverableTier} tier
 * @property {string} roleKey
 * @property {string} roleLabel
 * @property {number} score
 * @property {string} summary
 * @property {string} [supersededBy]
 * @property {boolean} [missing]
 * @property {string} reason
 */

const HARD_IGNORE_DIRS = new Set([
  '.git',
  'node_modules',
  '__pycache__',
  '.venv',
  'venv',
  '.pytest_cache',
  '.mypy_cache',
  '.next',
  '.nuxt',
  '.orca',
  '.system_generated',
  'chat-scratch',
  '.cache',
  'dist',
  'build',
  'coverage',
  '.turbo'
])

const HARD_IGNORE_EXTS = new Set([
  '.tmp',
  '.bak',
  '.swp',
  '.swo',
  '.pyc',
  '.pyo',
  '.lock',
  '.db-wal',
  '.db-shm',
  '.pid'
])

const HARD_IGNORE_NAMES = new Set([
  '.ds_store',
  'thumbs.db',
  'desktop.ini',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lockb'
])

const DOC_EXTS = new Set(['.docx', '.doc', '.pdf', '.pptx', '.ppt', '.rtf', '.odt'])
const SHEET_EXTS = new Set(['.xlsx', '.xlsm', '.xls', '.csv', '.tsv', '.ods'])
const VISUAL_EXTS = new Set(['.html', '.htm', '.svg', '.drawio', '.excalidraw'])
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif'])
const DATA_EXTS = new Set(['.json', '.yaml', '.yml', '.sql', '.xml'])
const SCRIPT_EXTS = new Set(['.py', '.sh', '.bash', '.zsh', '.ps1', '.bat', '.cmd', '.mjs', '.cjs', '.js', '.ts', '.tsx', '.jsx'])

const PROCESS_DIR_RE = /(^|[\\/])(scripts?|tmp|temp|scratch|_tmp|_scripts|intermediates?|build_scripts|tools)([\\/]|$)/i
const REFERENCE_DIR_RE = /(^|[\\/])(参考资料|参考文档|reference|references|refs|样本|素材|模板|templates?)([\\/]|$)/i
const HELPER_SCRIPT_NAME_RE = /^(build|gen|generate|make|check|verify|validate|clean|cleanup|parse|convert|render|export|extract|patch|fix|probe|test|debug|tmp|temp)[_-].+\.(py|js|mjs|cjs|ts|sh|ps1|bat|cmd)$/i
const HELPER_SUFFIX_RE = /[_-](build|builder|verify|checker|check|clean|cleanup|helper|tmp|temp|probe|render|export)\.(py|js|mjs|cjs|ts|sh|ps1|bat|cmd)$/i
const TEMPLATE_HTML_RE = /\.(tpl|template|raw|draft|intermediate)\.(html|htm|md|xml)$/i
const DOCX_INTERNAL_XML_RE = /(^|[\\/])(\[Content_Types\]\.xml|_rels[\\/]|word[\\/]|docProps[\\/])/i
const BOT_WORKSPACE_FILE_RE = /(?:^|[\\/])\.orca[\\/]bots[\\/][^\\/]+[\\/](.+)$/i
const BOT_INTERNAL_NOISE_REL_RE = /^(?:bot\.json|agents\.md|claude\.md|gemini\.md|memory\/journal\/.*|(?:\.agents|\.claude|\.gemini|skills|cron|sessions|logs)\/.*)$/i
const BOT_PERSONA_REL_RE = /^(?:soul\.md|memory\.md|memory\/[^/]+)$/i

function getBotWorkspaceRelPath(absPath) {
  const m = absPath ? BOT_WORKSPACE_FILE_RE.exec(absPath) : null
  return m ? m[1].replace(/\\/g, '/') : ''
}

const INTENT_RULES = [
  {
    intent: /** @type {IntentKind} */ ('doc_report'),
    keywords: ['prd', '需求', '预研', '报告', '方案', '文档', '白皮书', '手册', '汇报', '总结', 'docx', 'pdf', 'word', 'pptx', 'ppt', '幻灯片', 'report', 'proposal', 'spec', 'manual']
  },
  {
    intent: /** @type {IntentKind} */ ('diagram_visual'),
    keywords: ['架构图', '流程图', '时序图', '泳道图', '美化', '原型', '可视化', '图表', '预览', '截图', 'diagram', 'chart', 'flowchart', 'architecture', 'svg', 'html', 'drawio', 'excalidraw', 'mockup']
  },
  {
    intent: /** @type {IntentKind} */ ('spreadsheet_data'),
    keywords: ['表格', '台账', '清单', '统计', 'excel', 'xlsx', 'csv', 'tsv', 'spreadsheet', 'sheet']
  },
  {
    intent: /** @type {IntentKind} */ ('code_script'),
    keywords: ['脚本', '爬虫', '开发', '插件', '组件', '重构', '修复', '实现', '接口', 'script', 'python', 'plugin', 'cli', 'refactor', 'implement', 'fix bug', 'code', 'api']
  }
]

/**
 * Format byte size into a compact readable string.
 * @param {number} bytes
 * @returns {string}
 */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

/**
 * Detect the primary deliverable intent from the user's request text.
 * @param {string} promptText
 * @returns {IntentKind}
 */
export function detectIntent(promptText) {
  if (!promptText || typeof promptText !== 'string') return 'general'
  const lower = promptText.toLowerCase()
  let bestIntent = /** @type {IntentKind} */ ('general')
  let bestScore = 0
  for (const rule of INTENT_RULES) {
    let hits = 0
    for (const kw of rule.keywords) {
      if (lower.includes(kw)) hits += 1
    }
    if (hits > bestScore) {
      bestScore = hits
      bestIntent = rule.intent
    }
  }
  return bestIntent
}

/**
 * Determine whether a relative/absolute path belongs to ignored system/build locations.
 * Supports exact file rules prefixed with "file:" (matching absPath only) and legacy substring keywords.
 * @param {string} relPath
 * @param {string[]} [extraExcludes]
 * @param {string} [absPath]
 * @returns {boolean}
 */
export function isHardIgnoredPath(relPath, extraExcludes = [], absPath = '') {
  const normalized = relPath.replace(/\\/g, '/')
  const parts = normalized.split('/').filter(Boolean)
  for (const seg of parts) {
    if (HARD_IGNORE_DIRS.has(seg.toLowerCase())) return true
  }
  const base = (parts[parts.length - 1] || '').toLowerCase()
  if (HARD_IGNORE_NAMES.has(base)) return true
  if (base.startsWith('~$') || base.startsWith('.~') || /^~wrl\d+\.tmp$/i.test(base)) return true
  const ext = path.extname(base)
  if (HARD_IGNORE_EXTS.has(ext)) return true
  if (DOCX_INTERNAL_XML_RE.test(normalized)) return true
  const caseInsensitive = process.platform === 'win32' || process.platform === 'darwin'
  const normalizedAbs = absPath
    ? (caseInsensitive
      ? path.resolve(absPath).replace(/\\/g, '/').toLowerCase()
      : path.resolve(absPath).replace(/\\/g, '/'))
    : ''
  for (const pat of extraExcludes) {
    const rawTrimmed = String(pat || '').trim()
    if (!rawTrimmed) continue
    if (rawTrimmed.toLowerCase().startsWith('file:')) {
      const targetRaw = rawTrimmed.slice(5).replace(/\\/g, '/')
      const targetAbs = caseInsensitive ? targetRaw.toLowerCase() : targetRaw
      if (normalizedAbs && normalizedAbs === targetAbs) return true
      continue
    }
    if (normalized.toLowerCase().includes(rawTrimmed.toLowerCase())) return true
  }
  return false
}

/**
 * Extract version stem & numeric rank if filename encodes v1/v2/final etc.
 * @param {string} name
 * @returns {{ stem: string, versionNum: number, isFinal: boolean } | null}
 */
export function parseVersionToken(name) {
  const ext = path.extname(name)
  const base = name.slice(0, name.length - ext.length)
  const trailingMatch = base.match(/^(.*)[._-]v(\d+)$/i)
  if (trailingMatch) {
    return {
      stem: `${trailingMatch[1]}${ext}`.toLowerCase(),
      versionNum: Number(trailingMatch[2]),
      isFinal: false
    }
  }
  const match = base.match(/^(.*)[._-]v(\d+)([._-].*)$/i)
  if (match) {
    return {
      stem: `${match[1]}${match[3]}${ext}`.toLowerCase(),
      versionNum: Number(match[2]),
      isFinal: false
    }
  }
  const finalMatch = base.match(/^(.*)[._-](final|终稿|定稿)$/i)
  if (finalMatch) {
    return {
      stem: `${finalMatch[1]}${ext}`.toLowerCase(),
      versionNum: 99999,
      isFinal: true
    }
  }
  return null
}

function getFormatLabel(ext) {
  const clean = ext.replace(/^\./, '').toUpperCase()
  if (!clean) return 'FILE'
  return clean
}

function inferRoleInfo(item, tier, intent) {
  if (tier === 'process') return { roleKey: 'process', roleLabel: '过程文件' }
  if (tier === 'archived') return { roleKey: 'archived', roleLabel: '旧版本' }
  const ext = item.ext.toLowerCase()
  if (DOC_EXTS.has(ext)) return { roleKey: 'doc', roleLabel: '文档' }
  if (ext === '.md') {
    if (intent === 'doc_report' || /prd|需求|预研|报告|方案|整理|总结|design|spec|report/i.test(item.name)) {
      return { roleKey: 'doc', roleLabel: '文档' }
    }
    return { roleKey: 'note', roleLabel: '文档' }
  }
  if (SHEET_EXTS.has(ext)) return { roleKey: 'sheet', roleLabel: '表格' }
  if (ext === '.html' || ext === '.htm') return { roleKey: 'visual', roleLabel: '网页' }
  if (ext === '.svg' || ext === '.drawio' || ext === '.excalidraw') return { roleKey: 'visual', roleLabel: '图表' }
  if (IMAGE_EXTS.has(ext)) return { roleKey: 'image', roleLabel: '图片' }
  if (SCRIPT_EXTS.has(ext)) return { roleKey: 'code', roleLabel: '代码' }
  if (DATA_EXTS.has(ext)) return { roleKey: 'data', roleLabel: '数据' }
  return { roleKey: 'file', roleLabel: '文件' }
}

/**
 * Evaluate whether an item looks like an intermediate script or temporary artifact.
 * @param {CandidateFile} item
 * @param {IntentKind} intent
 * @param {string} promptText
 * @returns {{ isProcess: boolean, reason: string }}
 */
function evaluateProcessNoise(item, intent, promptText) {
  const relNorm = item.relPath.replace(/\\/g, '/')
  const lowerName = item.name.toLowerCase()
  const ext = item.ext.toLowerCase()
  const promptLower = (promptText || '').toLowerCase()

  const botRel = getBotWorkspaceRelPath(item.absPath)
  if (botRel && BOT_INTERNAL_NOISE_REL_RE.test(botRel) && !promptLower.includes(lowerName)) {
    return { isProcess: true, reason: 'Bot 内部配置或记忆日志' }
  }
  if (TEMPLATE_HTML_RE.test(lowerName)) {
    return { isProcess: true, reason: '模板/草稿中间文件' }
  }
  if (PROCESS_DIR_RE.test(relNorm)) {
    if (!promptLower.includes(lowerName)) {
      return { isProcess: true, reason: '位于过程脚本/临时目录' }
    }
  }
  if (HELPER_SCRIPT_NAME_RE.test(lowerName) || HELPER_SUFFIX_RE.test(lowerName)) {
    if (!promptLower.includes(lowerName) && intent !== 'code_script') {
      return { isProcess: true, reason: '构建/校验类过程脚本' }
    }
  }
  if (ext === '.log' || ext === '.err' || ext === '.out') {
    return { isProcess: true, reason: '运行日志文件' }
  }
  // In document/visual/spreadsheet turns, standalone scripts (.py/.sh/.ps1/etc.) are almost always process helpers
  // unless explicitly requested by filename or in code_script intent.
  if (SCRIPT_EXTS.has(ext) && intent !== 'code_script' && !promptLower.includes(lowerName)) {
    if (ext === '.py' || ext === '.sh' || ext === '.ps1' || ext === '.bat' || ext === '.cmd' || ext === '.cjs' || ext === '.mjs') {
      return { isProcess: true, reason: '辅助生成/处理脚本' }
    }
    if ((ext === '.js' || ext === '.ts') && !item.mentionedInResponse) {
      return { isProcess: true, reason: '辅助脚本文件' }
    }
  }
  if (ext === '.xml' && intent !== 'code_script' && !promptLower.includes('xml')) {
    return { isProcess: true, reason: '中间结构化 XML 文件' }
  }
  return { isProcess: false, reason: '' }
}

function scoreDeliverable(item, intent, promptText) {
  const ext = item.ext.toLowerCase()
  const promptLower = (promptText || '').toLowerCase()
  const nameLower = item.name.toLowerCase()
  let score = 0

  // 1. User prompt format or explicit name match
  if (promptLower.includes(nameLower) || (ext && promptLower.includes(ext.slice(1)))) {
    score += 35
  }

  // 2. Final planner response explicit mention (strongest delivery signal)
  if (item.mentionedInResponse) score += 45
  if (item.fromToolWrite) score += 12
  if (item.fromCommand) score += 8

  // 3. Format & Intent affinity
  if (DOC_EXTS.has(ext)) {
    score += intent === 'doc_report' ? 55 : 40
  } else if (ext === '.md') {
    if (/^(readme|changelog|license)\.md$/i.test(item.name)) {
      score += 8
    } else if (/prd|需求|预研|报告|方案|spec|design/i.test(item.name)) {
      score += intent === 'doc_report' ? 48 : 34
    } else {
      score += intent === 'doc_report' ? 32 : 18
    }
  } else if (SHEET_EXTS.has(ext)) {
    score += intent === 'spreadsheet_data' ? 52 : 34
  } else if (ext === '.html' || ext === '.htm' || ext === '.drawio' || ext === '.excalidraw' || ext === '.svg') {
    score += intent === 'diagram_visual' ? 46 : 30
  } else if (IMAGE_EXTS.has(ext)) {
    score += intent === 'diagram_visual' ? 32 : 22
  } else if (SCRIPT_EXTS.has(ext)) {
    score += intent === 'code_script' ? 36 : 12
  } else if (DATA_EXTS.has(ext)) {
    score += 18
  } else {
    score += 10
  }

  // 4. Boost deliverables directory
  if (/(^|[\\/])(产物|交付|deliverables?|outputs?|reports?|docs?)([\\/]|$)/i.test(item.relPath)) {
    score += 15
  }

  return score
}

/**
 * Filter, deduplicate versions, and rank candidate files into clean deliverable tiers.
 *
 * @param {CandidateFile[]} candidates
 * @param {{ userPrompt?: string, extraExcludes?: string[], includeArchivedVersions?: boolean, maxCards?: number }} [options]
 * @returns {{ intent: IntentKind, items: ClassifiedDeliverable[], deliverables: ClassifiedDeliverable[], suppressed: ClassifiedDeliverable[] }}
 */
export function classifyAndRankDeliverables(candidates, options = {}) {
  const userPrompt = options.userPrompt || ''
  const extraExcludes = options.extraExcludes || []
  const includeArchived = options.includeArchivedVersions === true
  const maxCards = typeof options.maxCards === 'number' && options.maxCards > 0 ? options.maxCards : 12
  const intent = detectIntent(userPrompt)

  /** @type {Map<string, CandidateFile>} */
  const unique = new Map()
  for (const c of candidates) {
    if (!c || !c.absPath) continue
    const rel = c.relPath || c.name
    if (isHardIgnoredPath(rel, extraExcludes, c.absPath)) continue
    const normalizedKey = path.resolve(c.absPath.replace(/\\/g, '/')).replace(/\\/g, '/')
    const key = process.platform === 'win32' ? normalizedKey.toLowerCase() : normalizedKey
    const prev = unique.get(key)
    if (!prev) {
      unique.set(key, c)
    } else {
      unique.set(key, {
        ...prev,
        ...c,
        fromToolWrite: Boolean(prev.fromToolWrite || c.fromToolWrite),
        fromCommand: Boolean(prev.fromCommand || c.fromCommand),
        mentionedInResponse: Boolean(prev.mentionedInResponse || c.mentionedInResponse),
        responseSnippet: c.responseSnippet || prev.responseSnippet
      })
    }
  }

  const hasActiveTurnDeliverables = [...unique.values()].some(
    (x) => !x.fromWorkspaceFallback && (x.fromToolWrite || x.mentionedInResponse || x.fromCommand)
  )
  const hasRealNonBotDeliverable = [...unique.values()].some((x) => {
    const xExt = (x.ext || path.extname(x.name)).toLowerCase()
    const xBotRel = getBotWorkspaceRelPath(x.absPath)
    if (xBotRel && (BOT_INTERNAL_NOISE_REL_RE.test(xBotRel) || BOT_PERSONA_REL_RE.test(xBotRel))) {
      return false
    }
    if (evaluateProcessNoise(x, intent, userPrompt).isProcess) return false
    return DOC_EXTS.has(xExt) || SHEET_EXTS.has(xExt) || VISUAL_EXTS.has(xExt) || !xBotRel
  })
  const internalSourceFilesCount = [...unique.values()].filter((x) => {
    const rn = (x.relPath || x.name).replace(/\\/g, '/')
    const ext = (x.ext || path.extname(x.name)).toLowerCase()
    return /(^|\/)(src|lib|core|components|packages|utils|hooks)\//i.test(rn) && (SCRIPT_EXTS.has(ext) || VISUAL_EXTS.has(ext))
  }).length
  const isMultiFileCodeProject = internalSourceFilesCount >= 3

  /** @type {ClassifiedDeliverable[]} */
  const scored = []
  for (const item of unique.values()) {
    const noise = evaluateProcessNoise(item, intent, userPrompt)
    const ext = (item.ext || path.extname(item.name)).toLowerCase()
    const relNorm = (item.relPath || item.name).replace(/\\/g, '/')
    const lowerName = item.name.toLowerCase()
    const isTestOrDts =
      /\.(test|spec|check)\.[a-z]+$/i.test(lowerName) ||
      /\.d\.(ts|mts|cts)$/i.test(lowerName) ||
      /^(tsconfig|package)\.json$/i.test(lowerName)
    const isBoilerplateMd = /^(readme|changelog|license)\.md$/i.test(lowerName)
    const isReferenceDir = REFERENCE_DIR_RE.test(relNorm)
    const isInternalSourceModule = /(^|\/)(src|lib|core|components|packages|utils|hooks)\//i.test(relNorm)
    const isProjectManifest = /^(orca-plugin\.json|package\.json)$/i.test(lowerName)
    const isExplicitlyNamed = Boolean(userPrompt && userPrompt.toLowerCase().includes(lowerName))
    const isUntouchedFallback = Boolean(
      item.fromWorkspaceFallback && !item.fromToolWrite && !item.mentionedInResponse && !item.fromCommand
    )
    const botRel = getBotWorkspaceRelPath(item.absPath)
    const isBotPersonaFile = Boolean(botRel && BOT_PERSONA_REL_RE.test(botRel))
    const score = noise.isProcess ? -100 : scoreDeliverable({ ...item, ext }, intent, userPrompt)

    /** @type {DeliverableTier} */
    let tier = 'supporting'
    if (noise.isProcess) {
      tier = 'process'
    } else if (isReferenceDir && !item.fromToolWrite && !item.mentionedInResponse) {
      tier = 'supporting'
    } else if (
      isBotPersonaFile &&
      !isExplicitlyNamed &&
      (isUntouchedFallback || hasRealNonBotDeliverable || !(item.fromToolWrite && item.mentionedInResponse))
    ) {
      tier = 'supporting'
    } else if (hasActiveTurnDeliverables && isUntouchedFallback) {
      tier = 'supporting'
    } else if (isMultiFileCodeProject && isInternalSourceModule && !isExplicitlyNamed) {
      // In multi-file engineering tasks, keep individual src/ modules in "other files" instead of flooding primary deliverables.
      tier = 'supporting'
    } else if (
      DOC_EXTS.has(ext) ||
      SHEET_EXTS.has(ext) ||
      (ext === '.md' && (!isBoilerplateMd || item.mentionedInResponse || isMultiFileCodeProject)) ||
      (isMultiFileCodeProject && isProjectManifest && !item.fromWorkspaceFallback) ||
      (VISUAL_EXTS.has(ext) &&
        (intent === 'diagram_visual' ||
          item.mentionedInResponse ||
          !/^(src|test|tests|assets)[\\/]/i.test(relNorm))) ||
      (IMAGE_EXTS.has(ext) && Boolean(item.mentionedInResponse)) ||
      (intent === 'code_script' && SCRIPT_EXTS.has(ext) && !isTestOrDts && score >= 35) ||
      (item.mentionedInResponse && !isTestOrDts && score >= 65)
    ) {
      tier = 'primary'
    }

    const sizeLabel = formatBytes(item.sizeBytes)
    const formatLabel = getFormatLabel(ext)
    const roleInfo = inferRoleInfo({ ...item, ext }, tier, intent)
    const summary = item.responseSnippet
      ? `${formatLabel} · ${sizeLabel} · ${item.responseSnippet}`
      : `${formatLabel} · ${sizeLabel}`

    scored.push({
      absPath: item.absPath,
      relPath: item.relPath || item.name,
      name: item.name,
      ext,
      formatLabel,
      sizeBytes: item.sizeBytes,
      sizeLabel,
      mtimeMs: item.mtimeMs,
      tier,
      roleKey: roleInfo.roleKey,
      roleLabel: roleInfo.roleLabel,
      score,
      summary,
      missing: Boolean(item.missing),
      reason: noise.isProcess ? noise.reason : roleInfo.roleLabel
    })
  }

  // Collapse older versions (e.g. v1 when v2 exists) unless requested otherwise.
  /** @type {Map<string, { maxVer: number, maxName: string }>} */
  const latestVersions = new Map()
  for (const item of scored) {
    if (item.tier === 'process') continue
    const ver = parseVersionToken(item.name)
    if (!ver) continue
    const dirKey = `${path.dirname(item.relPath)}::${ver.stem}`
    const existing = latestVersions.get(dirKey)
    if (!existing || ver.versionNum > existing.maxVer) {
      latestVersions.set(dirKey, { maxVer: ver.versionNum, maxName: item.name })
    }
  }

  for (const item of scored) {
    if (item.tier === 'process') continue
    const ver = parseVersionToken(item.name)
    if (!ver) continue
    const dirKey = `${path.dirname(item.relPath)}::${ver.stem}`
    const latest = latestVersions.get(dirKey)
    if (latest && ver.versionNum < latest.maxVer) {
      item.supersededBy = latest.maxName
      item.reason = `已有新版 ${latest.maxName}`
      if (!includeArchived) {
        item.tier = 'archived'
        item.roleKey = 'archived'
        item.roleLabel = '旧版本'
        item.score -= 50
      }
    }
  }

  const tierOrder = { primary: 0, supporting: 1, archived: 2, process: 3 }
  scored.sort((a, b) => {
    const td = tierOrder[a.tier] - tierOrder[b.tier]
    if (td !== 0) return td
    if (b.score !== a.score) return b.score - a.score
    return b.mtimeMs - a.mtimeMs
  })

  const deliverables = scored
    .filter((x) => x.tier === 'primary' || x.tier === 'supporting')
    .slice(0, maxCards)
  const suppressed = scored.filter((x) => x.tier === 'process' || x.tier === 'archived')

  return {
    intent,
    items: scored,
    deliverables,
    suppressed
  }
}
