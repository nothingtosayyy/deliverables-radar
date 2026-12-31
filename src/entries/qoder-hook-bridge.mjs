import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { classifyAndRankDeliverables } from '../core/classifier.mjs'
import { collectCandidateFiles } from '../core/collector.mjs'
import { emitChatVisualCard } from '../core/card-html.mjs'
import { getDeliverablesIndexDir, readGlobalPrefs } from '../core/hook-installer.mjs'
import { getQoderCnConfigDir } from '../core/agents/integrations.mjs'

function readStdin() {
  return new Promise((resolve) => {
    let data = ''
    const timer = setTimeout(() => resolve(data), 1500)
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (chunk) => { data += chunk })
    process.stdin.on('end', () => { clearTimeout(timer); resolve(data) })
    process.stdin.on('error', () => { clearTimeout(timer); resolve(data) })
  })
}

function turnAlreadyHasVisual(transcriptPath) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return false
  try {
    const lines = fs.readFileSync(transcriptPath, 'utf8').trim().split(/\r?\n/)
    let startIdx = 0
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      try {
        const parsed = JSON.parse(lines[i])
        if (parsed?.type === 'user' && typeof parsed?.message?.content === 'string') {
          startIdx = i
          break
        }
        if (parsed?.type === 'USER_INPUT') {
          startIdx = i
          break
        }
      } catch {
        // ignore malformed line
      }
    }
    for (const raw of lines.slice(startIdx)) {
      try {
        const step = JSON.parse(raw)
        if (step?.type === 'assistant' && Array.isArray(step.message?.content)) {
          for (const block of step.message.content) {
            if (
              block?.type === 'text' &&
              typeof block.text === 'string' &&
              block.text.includes('::orca-visual{file="deliverables-')
            ) {
              return true
            }
            if (block?.type === 'tool_use' && String(block.name || '').includes('deliverables_summarize')) {
              return true
            }
          }
        }
        if (
          step?.type === 'PLANNER_RESPONSE' &&
          typeof step.content === 'string' &&
          step.content.includes('::orca-visual{file="deliverables-')
        ) {
          return true
        }
      } catch {
        // ignore malformed line
      }
    }
    return false
  } catch {
    return false
  }
}

function statePathFor(sessionId, workspacePath) {
  const safe = String(sessionId || '').replace(/[^a-zA-Z0-9_-]/g, '') || crypto
    .createHash('sha1')
    .update(path.resolve(workspacePath))
    .digest('hex')
    .slice(0, 12)
  return path.join(getDeliverablesIndexDir(os.homedir()), `qoder-hook-${safe}.json`)
}

async function main() {
  if (!process.env.ORCA_CHAT_SCRATCH_DIR) {
    process.stdout.write('{}')
    return
  }

  const raw = await readStdin()
  let input = {}
  try {
    input = raw.trim() ? JSON.parse(raw) : {}
  } catch {
    process.stdout.write('{}')
    return
  }

  const transcriptHint = String(input.transcript_path || input.transcriptPath || '').replace(/\\/g, '/').toLowerCase()
  const home = os.homedir()
  const qoderCnNorm = path.resolve(getQoderCnConfigDir(home)).replace(/\\/g, '/').toLowerCase()
  const prefs = readGlobalPrefs(home)
  const disabled = new Set(prefs.disabledAgents || [])
  const inferredAgent =
    (qoderCnNorm && (transcriptHint === qoderCnNorm || transcriptHint.startsWith(`${qoderCnNorm}/`))) ||
    transcriptHint.includes('.qoder-cn')
      ? 'qoder-cn'
      : transcriptHint.includes('.qoder')
        ? 'qoder'
        : transcriptHint.includes('.claude')
          ? 'claude'
          : ''
  if (inferredAgent && disabled.has(inferredAgent)) {
    process.stdout.write('{}')
    return
  }

  if (input.stop_hook_active === true) {
    process.stdout.write('{}')
    return
  }

  const eventName = String(input.hook_event_name || input.hookEventName || '')
  if (eventName && eventName !== 'Stop') {
    process.stdout.write('{}')
    return
  }

  const workspacePath = input.cwd || input.workspacePath || (Array.isArray(input.workspacePaths) && input.workspacePaths[0]) || process.cwd()
  if (!workspacePath || !fs.existsSync(workspacePath)) {
    process.stdout.write('{}')
    return
  }

  const transcriptPath = input.transcript_path || input.transcriptPath || ''
  if (turnAlreadyHasVisual(transcriptPath)) {
    process.stdout.write('{}')
    return
  }

  const extraExcludes = Array.isArray(prefs.extraExcludedGlobs) ? prefs.extraExcludedGlobs : []
  const collected = collectCandidateFiles({
    workspacePath,
    userPrompt: input.lastUserInput || input.prompt || '',
    scanAgySessions: true,
    includeWorkspaceRecent: false,
    allowWorkspaceFallback: false,
    currentTurnOnly: true,
    extraExcludes,
    transcriptPath
  })
  const activeWriteCandidates = collected.candidates.filter(
    (c) => !c.fromWorkspaceFallback && (c.fromToolWrite || c.fromCommand)
  )
  if (activeWriteCandidates.length === 0) {
    process.stdout.write('{}')
    return
  }
  const ranked = classifyAndRankDeliverables(activeWriteCandidates, {
    userPrompt: collected.userPrompt || input.lastUserInput || input.prompt || '',
    extraExcludes,
    includeArchivedVersions: prefs.includeArchivedVersions === true
  })
  const primaries = prefs.filterProcessDeliverables === false
    ? ranked.items
    : ranked.items.filter((x) => x.tier === 'primary')
  const suppressed = prefs.filterProcessDeliverables === false
    ? []
    : ranked.items.filter((x) => x.tier !== 'primary')
  if (primaries.length === 0) {
    process.stdout.write('{}')
    return
  }

  const sessionId = input.session_id || input.sessionId || collected.conversationId || ''
  const signature = primaries.map((d) => `${d.absPath}:${d.mtimeMs}`).join('|')
  const statePath = statePathFor(sessionId, workspacePath)
  let prevState = {}
  try {
    if (fs.existsSync(statePath)) prevState = JSON.parse(fs.readFileSync(statePath, 'utf8'))
  } catch {
    prevState = {}
  }
  if (prevState.emittedSignature === signature) {
    process.stdout.write('{}')
    return
  }

  const visual = emitChatVisualCard({
    deliverables: primaries,
    suppressed,
    intent: ranked.intent,
    conversationId: sessionId || collected.conversationId,
    lang: prefs.language,
    themeMode: prefs.themeMode,
    maxVisibleItems: prefs.chatCardMaxItems
  })

  const instruction = visual.visualTag
    ? `Include this exact line at the very end of your final reply (outside code blocks): ${visual.visualTag}`
    : visual.markdownFallback
      ? `Append this concise deliverable list at the very end of your final reply:\n${visual.markdownFallback}`
      : ''
  if (!instruction) {
    process.stdout.write('{}')
    return
  }

  try {
    fs.mkdirSync(path.dirname(statePath), { recursive: true })
    fs.writeFileSync(statePath, JSON.stringify({ ...prevState, emittedSignature: signature }), 'utf8')
  } catch {
    // ignore state write failures
  }

  process.stdout.write(
    JSON.stringify({
      decision: 'block',
      reason: `[Deliverables Radar] Ready-to-render deliverable card prepared. ${instruction}`
    })
  )
}

main().catch(() => {
  process.stdout.write('{}')
})
