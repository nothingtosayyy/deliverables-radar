import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { classifyAndRankDeliverables } from '../core/classifier.mjs'
import { collectCandidateFiles } from '../core/collector.mjs'
import { emitChatVisualCard } from '../core/card-html.mjs'
import { getDeliverablesIndexDir, readGlobalPrefs } from '../core/hook-installer.mjs'
import { atomicWrite } from '../core/file-transaction.mjs'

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

function writeSnapshotIndex(workspacePath, payload) {
  try {
    const dir = getDeliverablesIndexDir(os.homedir())
    fs.mkdirSync(dir, { recursive: true })
    const hash = crypto.createHash('sha1').update(path.resolve(workspacePath)).digest('hex').slice(0, 12)
    atomicWrite(path.join(dir, `${hash}.hook.json`), JSON.stringify(payload))
  } catch {
    // ignore index write failures
  }
}

function turnAlreadyHasVisual(transcriptPath) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return false
  try {
    const lines = fs.readFileSync(transcriptPath, 'utf8').trim().split(/\r?\n/)
    let lastUserIdx = -1
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      try {
        const parsed = JSON.parse(lines[i])
        if (parsed?.type === 'USER_INPUT') {
          lastUserIdx = i
          break
        }
      } catch {
        // ignore malformed line
      }
    }
    const tailLines = lines.slice(Math.max(0, lastUserIdx))
    for (const raw of tailLines) {
      try {
        const step = JSON.parse(raw)
        if (step?.type !== 'PLANNER_RESPONSE') continue
        if (typeof step.content === 'string' && step.content.includes('::orca-visual{file="deliverables-')) {
          return true
        }
        if (
          Array.isArray(step.tool_calls) &&
          step.tool_calls.some((tc) => String(tc?.name || '').includes('deliverables_summarize'))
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

async function main() {
  const prefs = readGlobalPrefs(os.homedir())
  if (Array.isArray(prefs.disabledAgents) && prefs.disabledAgents.includes('antigravity')) {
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

  const eventName = input.hookEventName || ''
  const workspacePath = Array.isArray(input.workspacePaths) && input.workspacePaths[0]
    ? input.workspacePaths[0]
    : (input.cwd || '')
  const scratchDir = input.artifactDirectoryPath ? path.join(input.artifactDirectoryPath, 'scratch') : ''
  const statePath = scratchDir ? path.join(scratchDir, '.deliverables-hook-state.json') : ''

  if (eventName === 'PreInvocation') {
    if (input.invocationNum === 0 && scratchDir && statePath) {
      try {
        fs.mkdirSync(scratchDir, { recursive: true })
        fs.writeFileSync(statePath, JSON.stringify({
          conversationId: input.conversationId || '',
          turnStartedAtMs: Date.now(),
          emittedSignature: ''
        }), 'utf8')
      } catch {
        // ignore
      }
    }
    process.stdout.write('{}')
    return
  }

  if (eventName === 'PostInvocation' && workspacePath) {
    const extraExcludes = Array.isArray(prefs.extraExcludedGlobs) ? prefs.extraExcludedGlobs : []
    const collected = collectCandidateFiles({
      workspacePath,
      userPrompt: input.lastUserInput || '',
      scanAgySessions: true,
      includeWorkspaceRecent: false,
      allowWorkspaceFallback: false,
      currentTurnOnly: true,
      extraExcludes,
      transcriptPath: input.transcriptPath || ''
    })
    const activeWriteCandidates = collected.candidates.filter(
      (c) => !c.fromWorkspaceFallback && (c.fromToolWrite || c.fromCommand)
    )
    if (activeWriteCandidates.length === 0) {
      process.stdout.write('{}')
      return
    }
    const ranked = classifyAndRankDeliverables(activeWriteCandidates, {
      userPrompt: collected.userPrompt || input.lastUserInput || '',
      extraExcludes,
      includeArchivedVersions: prefs.includeArchivedVersions === true
    })

    const primaries = prefs.filterProcessDeliverables === false
      ? ranked.items
      : ranked.items.filter((x) => x.tier === 'primary')
    const suppressed = prefs.filterProcessDeliverables === false
      ? []
      : ranked.items.filter((x) => x.tier !== 'primary')

    writeSnapshotIndex(workspacePath, {
      workspacePath,
      conversationId: input.conversationId || collected.conversationId,
      intent: ranked.intent,
      deliverables: primaries,
      suppressed,
      updatedAtMs: Date.now()
    })

    if (primaries.length > 0 && statePath && !turnAlreadyHasVisual(input.transcriptPath)) {
      const signature = primaries.map((d) => `${d.absPath}:${d.mtimeMs}`).join('|')
      let prevState = {}
      try {
        if (fs.existsSync(statePath)) prevState = JSON.parse(fs.readFileSync(statePath, 'utf8'))
      } catch {
        prevState = {}
      }
      if (prevState.emittedSignature !== signature) {
        const visual = emitChatVisualCard({
          deliverables: primaries,
          suppressed,
          intent: ranked.intent,
          conversationId: input.conversationId || collected.conversationId,
          lang: prefs.language,
          themeMode: prefs.themeMode,
          maxVisibleItems: prefs.chatCardMaxItems
        })
        if (visual.visualTag) {
          try {
            fs.writeFileSync(statePath, JSON.stringify({ ...prevState, emittedSignature: signature }), 'utf8')
          } catch {
            // ignore
          }
          // Plain systemMessage (without metadata struct) avoids protojson map reflection panic
          process.stdout.write(JSON.stringify({
            injectSteps: [
              {
                systemMessage: {
                  systemMessage: `[Deliverables Radar] Ready-to-render deliverable card prepared. Include this exact line at the very end of your final reply (outside code blocks): ${visual.visualTag}`
                }
              }
            ]
          }))
          return
        }
      }
    }
  }

  process.stdout.write('{}')
}

main().catch(() => {
  process.stdout.write('{}')
})
